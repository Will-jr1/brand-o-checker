import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  FileText,
  Image as ImageIcon,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Copy,
  Check,
  RefreshCw,
  ArrowRight,
  Code2,
  MapPin,
  Upload,
  Globe
} from 'lucide-react';
import type {
  Status,
  Rgb,
  PaletteColor,
  BrandRules,
  TypographyAnalysis,
  Annotation,
  ChecklistItem,
  AnalysisResult
} from './types';
import { extractManualFromPdfLocal } from './lib/pdfLocal';
import type { ManualXray } from './lib/manualXray';
import UploadDropzone from './components/UploadDropzone';
import DeviationViewer from './components/DeviationViewer';
import ManualXrayPanel from './components/ManualXray';

interface BatchAssetItem {
  id: string;
  name: string;
  sizeKb: number;
  dataUrl: string;
  error?: string | null;
  result?: AnalysisResult | null;
}

const EMPTY_BRAND_RULES: BrandRules = {
  brand: '',
  palette: {
    toleranceDeltaE: 14,
    colors: []
  },
  typography: {
    primaryFont: '',
    secondaryFont: '',
    minHierarchyRatio: 2.0,
    forbiddenStyles: []
  },
  logo: {
    clearspaceModule: '1.5x',
    minMarginPercent: 6,
    allowedBackgrounds: []
  },
  contrast: {
    minWcagRatio: 4.5
  },
  artDirection: {
    style: '',
    toneOfVoice: ''
  }
};

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((x) => {
        const hex = Math.round(x).toString(16);
        return hex.length === 1 ? '0' + hex : hex;
      })
      .join('')
      .toUpperCase()
  );
}

function rgbToLab({ r, g, b }: Rgb) {
  let rNorm = r / 255;
  let gNorm = g / 255;
  let bNorm = b / 255;

  rNorm = rNorm > 0.04045 ? Math.pow((rNorm + 0.055) / 1.055, 2.4) : rNorm / 12.92;
  gNorm = gNorm > 0.04045 ? Math.pow((gNorm + 0.055) / 1.055, 2.4) : gNorm / 12.92;
  bNorm = bNorm > 0.04045 ? Math.pow((bNorm + 0.055) / 1.055, 2.4) : bNorm / 12.92;

  const x = (rNorm * 0.4124 + gNorm * 0.3576 + bNorm * 0.1805) / 0.95047;
  const y = (rNorm * 0.2126 + gNorm * 0.7152 + bNorm * 0.0722) / 1.0;
  const z = (rNorm * 0.0193 + gNorm * 0.1192 + bNorm * 0.9505) / 1.08883;

  const fx = x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116;
  const fy = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
  const fz = z > 0.008856 ? Math.cbrt(z) : 7.787 * z + 16 / 116;

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz)
  };
}

function calculateDeltaE(hex1: string, hex2: string): number {
  const lab1 = rgbToLab(hexToRgb(hex1));
  const lab2 = rgbToLab(hexToRgb(hex2));
  const dL = lab1.L - lab2.L;
  const da = lab1.a - lab2.a;
  const db = lab1.b - lab2.b;
  return Math.round(Math.sqrt(dL * dL + da * da + db * db) * 10) / 10;
}

function getRelativeLuminance({ r, g, b }: Rgb): number {
  const [rs, gs, bs] = [r, g, b].map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
}

function calculateWcagContrast(hex1: string, hex2: string): number {
  const lum1 = getRelativeLuminance(hexToRgb(hex1));
  const lum2 = getRelativeLuminance(hexToRgb(hex2));
  const brightest = Math.max(lum1, lum2);
  const darkest = Math.min(lum1, lum2);
  return Math.round(((brightest + 0.05) / (darkest + 0.05)) * 100) / 100;
}

interface PositionedColor {
  extractedHex: string;
  percentage: number;
  closestOfficial: PaletteColor;
  deltaE: number;
  isCompliant: boolean;
  pinXPercent: number;
  pinYPercent: number;
}

function extractDominantColorsWithPositions(
  imgElement: HTMLImageElement,
  officialPalette: PaletteColor[],
  toleranceDeltaE: number
): {
  colors: PositionedColor[];
  bestContrast: number;
  contrastPair: string[];
  dimensions: { width: number; height: number };
} {
  const canvas = document.createElement('canvas');
  const maxDim = 240;
  const ratio = Math.min(maxDim / imgElement.naturalWidth, maxDim / imgElement.naturalHeight, 1);
  canvas.width = Math.max(1, Math.round(imgElement.naturalWidth * ratio));
  canvas.height = Math.max(1, Math.round(imgElement.naturalHeight * ratio));

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível neste navegador.');
  ctx.drawImage(imgElement, 0, 0, canvas.width, canvas.height);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const buckets = new Map<
    string,
    { count: number; rSum: number; gSum: number; bSum: number; xSum: number; ySum: number }
  >();
  let totalValidPixels = 0;

  for (let y = 0; y < canvas.height; y++) {
    for (let x = 0; x < canvas.width; x++) {
      const idx = (y * canvas.width + x) * 4;
      const r = imageData[idx];
      const g = imageData[idx + 1];
      const b = imageData[idx + 2];
      const a = imageData[idx + 3];

      if (a < 220) continue;

      totalValidPixels++;
      const qr = Math.min(255, Math.round(r / 8) * 8);
      const qg = Math.min(255, Math.round(g / 8) * 8);
      const qb = Math.min(255, Math.round(b / 8) * 8);
      const key = `${qr},${qg},${qb}`;

      const entry = buckets.get(key);
      if (entry) {
        entry.count++;
        entry.rSum += r;
        entry.gSum += g;
        entry.bSum += b;
        entry.xSum += x;
        entry.ySum += y;
      } else {
        buckets.set(key, { count: 1, rSum: r, gSum: g, bSum: b, xSum: x, ySum: y });
      }
    }
  }

  const rawClusters = Array.from(buckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 35)
    .map((c) => {
      const hex = rgbToHex(c.rSum / c.count, c.gSum / c.count, c.bSum / c.count);
      const avgX = c.xSum / c.count / Math.max(1, canvas.width);
      const avgY = c.ySum / c.count / Math.max(1, canvas.height);
      return {
        hex,
        count: c.count,
        xWeighted: c.xSum,
        yWeighted: c.ySum,
        pinXPercent: Math.min(88, Math.max(12, Math.round(avgX * 1000) / 10)),
        pinYPercent: Math.min(88, Math.max(12, Math.round(avgY * 1000) / 10))
      };
    });

  const merged: {
    hex: string;
    count: number;
    xWeighted: number;
    yWeighted: number;
    pinXPercent: number;
    pinYPercent: number;
  }[] = [];

  for (const cluster of rawClusters) {
    const existing = merged.find((m) => calculateDeltaE(m.hex, cluster.hex) < 9.5);
    if (existing) {
      existing.count += cluster.count;
      existing.xWeighted += cluster.xWeighted;
      existing.yWeighted += cluster.yWeighted;
      const avgX = existing.xWeighted / existing.count / Math.max(1, canvas.width);
      const avgY = existing.yWeighted / existing.count / Math.max(1, canvas.height);
      existing.pinXPercent = Math.min(88, Math.max(12, Math.round(avgX * 1000) / 10));
      existing.pinYPercent = Math.min(88, Math.max(12, Math.round(avgY * 1000) / 10));
    } else {
      merged.push({ ...cluster });
    }
  }

  const fallbackColor: PaletteColor = {
    name: 'Sem cor oficial',
    hex: '#000000',
    role: 'Referência',
    expectedShare: '-'
  };

  const topColors: PositionedColor[] = merged
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((item) => {
      const percentage = Math.max(
        0.5,
        Math.round((item.count / Math.max(1, totalValidPixels)) * 1000) / 10
      );

      let closestOfficial = officialPalette[0] || fallbackColor;
      let minDeltaE = officialPalette.length > 0 ? Infinity : 0;

      for (const off of officialPalette) {
        const dE = calculateDeltaE(item.hex, off.hex);
        if (dE < minDeltaE) {
          minDeltaE = dE;
          closestOfficial = off;
        }
      }

      const isCompliant = officialPalette.length > 0 ? minDeltaE <= toleranceDeltaE : true;

      return {
        extractedHex: item.hex,
        percentage,
        closestOfficial,
        deltaE: minDeltaE,
        isCompliant,
        pinXPercent: item.pinXPercent,
        pinYPercent: item.pinYPercent
      };
    });

  let bestContrast = 1;
  let contrastPair = [
    topColors[0]?.extractedHex || '#000000',
    topColors[1]?.extractedHex || '#FFFFFF'
  ];

  for (let i = 0; i < topColors.length; i++) {
    for (let j = i + 1; j < topColors.length; j++) {
      const c = calculateWcagContrast(topColors[i].extractedHex, topColors[j].extractedHex);
      if (c > bestContrast) {
        bestContrast = c;
        contrastPair = [topColors[i].extractedHex, topColors[j].extractedHex];
      }
    }
  }

  return {
    colors: topColors,
    bestContrast,
    contrastPair,
    dimensions: { width: imgElement.naturalWidth, height: imgElement.naturalHeight }
  };
}

function evaluateImageElement(img: HTMLImageElement, rules: BrandRules): AnalysisResult {
  const officialPalette: PaletteColor[] = rules.palette?.colors || [];
  const toleranceDeltaE = rules.palette?.toleranceDeltaE ?? 14;
  const minWcag = rules.contrast?.minWcagRatio ?? 4.5;

  const pixelData = extractDominantColorsWithPositions(img, officialPalette, toleranceDeltaE);

  let compliantArea = 0;
  let totalEvaluatedArea = 0;
  pixelData.colors.forEach((c) => {
    totalEvaluatedArea += c.percentage;
    if (c.isCompliant) {
      compliantArea += c.percentage;
    } else if (c.deltaE <= toleranceDeltaE * 1.8) {
      compliantArea += c.percentage * 0.45;
    }
  });

  const hasPaletteRules = officialPalette.length > 0;
  const colorComplianceRatio =
    !hasPaletteRules ? 0.75 : totalEvaluatedArea > 0 ? compliantArea / totalEvaluatedArea : 0;
  const colorScore = Math.min(100, Math.round(colorComplianceRatio * 100));

  const criticalScore = Math.round(colorScore * 0.75 + 75 * 0.25);

  const contrastPass = pixelData.bestContrast >= minWcag;
  const contrastScore = contrastPass
    ? 98
    : Math.max(35, Math.round((pixelData.bestContrast / minWcag) * 85));

  const typographyAnalysis: TypographyAnalysis = {
    detectedStyle: 'Sem leitura de glifo no modo local',
    confidence: 65,
    matchStatus: 'warn',
    hierarchyRatio: `Mín. ${rules.typography?.minHierarchyRatio || 2.0}x no manual`,
    note: rules.typography?.primaryFont
      ? `Manual / DS pede ${rules.typography.primaryFont}. No modo local sem OCR, a família tipográfica em imagem não é lida automaticamente.`
      : 'Nenhuma fonte definida no manual/DS e sem leitura automática de glifo no modo local.'
  };

  const structuralScore = Math.round(75 * 0.45 + contrastScore * 0.55);
  const aestheticScore = colorScore >= 75 ? 88 : 74;

  const totalScore = Math.round(
    criticalScore * 0.4 + structuralScore * 0.35 + aestheticScore * 0.25
  );

  const annotations: Annotation[] = pixelData.colors.slice(0, 4).map((c, idx) => {
    const type: Status = !hasPaletteRules
      ? 'warn'
      : c.isCompliant
      ? 'pass'
      : c.deltaE > toleranceDeltaE * 1.5
      ? 'fail'
      : 'warn';
    return {
      id: `pin-color-${idx}`,
      type,
      pillar: 'Cor no pixel',
      label: hasPaletteRules
        ? `${c.extractedHex} · ΔE ${c.deltaE}`
        : `${c.extractedHex} (${c.percentage}%)`,
      detail: !hasPaletteRules
        ? `Cor extraída ocupando ${c.percentage}% da área. Adicione cores nas regras para calcular Delta-E.`
        : c.isCompliant
        ? `Dentro da tolerância (≤ ${toleranceDeltaE}) para ${c.closestOfficial.name} (${c.closestOfficial.hex}). Ocupa ${c.percentage}% da área.`
        : `Desvio em relação a ${c.closestOfficial.name} (${c.closestOfficial.hex}). Ocupa ${c.percentage}% da área.`,
      box: {
        top: `${c.pinYPercent}%`,
        left: `${c.pinXPercent}%`,
        width: '0%',
        height: '0%'
      }
    };
  });

  const offBrandColor = hasPaletteRules ? pixelData.colors.find((c) => !c.isCompliant) : undefined;

  const checklist: ChecklistItem[] = [
    {
      id: 'chk-palette',
      pillar: 'Crítico (40%)',
      title: 'Paleta de cores (pixels)',
      status: !hasPaletteRules
        ? 'warn'
        : colorScore >= 85
        ? 'pass'
        : colorScore >= 60
        ? 'warn'
        : 'fail',
      metric: hasPaletteRules ? `${colorScore}% aderente` : 'Sem paleta definida',
      description: !hasPaletteRules
        ? 'A fonte carregada não possui códigos hex na paleta. Edite o JSON para incluir as cores oficiais.'
        : offBrandColor
        ? `Detectado ${offBrandColor.extractedHex} (${offBrandColor.percentage}% da área) com Delta-E ${offBrandColor.deltaE} vs. ${offBrandColor.closestOfficial.hex}.`
        : `Cores dominantes dentro do limite Delta-E ≤ ${toleranceDeltaE} para ${officialPalette
            .map((c) => c.hex)
            .join(', ')}.`
    },
    {
      id: 'chk-contrast',
      pillar: 'Estrutural (35%)',
      title: 'Contraste WCAG',
      status: contrastPass ? 'pass' : 'fail',
      metric: `${pixelData.bestContrast}:1 (mín. ${minWcag}:1)`,
      description: contrastPass
        ? `Maior contraste entre cores dominantes (${pixelData.contrastPair[0]} e ${pixelData.contrastPair[1]}) atende ao mínimo de ${minWcag}:1.`
        : `Contraste abaixo do mínimo exigido (${minWcag}:1). Revise pares de texto e fundo.`
    },
    {
      id: 'chk-logo',
      pillar: 'Identidade',
      title: 'Presença da logo na peça',
      status: 'warn',
      metric: 'Não verificada no modo local',
      description:
        'A leitura local de pixels não identifica automaticamente a presença da logo ou área de respiro sem visão computacional.'
    },
    {
      id: 'chk-typo',
      pillar: 'Estrutural (35%)',
      title: 'Tipografia',
      status: typographyAnalysis.matchStatus,
      metric: typographyAnalysis.detectedStyle,
      description: typographyAnalysis.note
    },
    {
      id: 'chk-art',
      pillar: 'Estético & Verbal (25%)',
      title: 'Direção de arte & tom de voz',
      status: rules.artDirection?.style || rules.artDirection?.toneOfVoice ? 'pass' : 'warn',
      metric:
        rules.artDirection?.style || rules.artDirection?.toneOfVoice
          ? 'Diretriz registrada'
          : 'Sem diretriz registrada',
      description:
        rules.artDirection?.style ||
        rules.artDirection?.toneOfVoice ||
        'Nenhuma diretriz verbal ou de direção de arte encontrada.'
    }
  ];

  return {
    totalScore,
    pillars: {
      critical: criticalScore,
      structural: structuralScore,
      aesthetic: aestheticScore
    },
    pixelData: {
      colors: pixelData.colors.map(({ pinXPercent: _px, pinYPercent: _py, ...rest }) => rest),
      bestContrast: pixelData.bestContrast,
      contrastPair: pixelData.contrastPair,
      dimensions: pixelData.dimensions
    },
    typographyAnalysis,
    annotations,
    checklist,
    timestamp: new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
  };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Não foi possível abrir o arquivo como imagem.'));
    el.src = src;
  });
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => resolve(String(ev.target?.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo.'));
    reader.readAsDataURL(file);
  });
}

const MAX_PDF_BYTES = 4_200_000;

const isManualFile = (f: File) => /\.(pdf|json)$/i.test(f.name);
const isImageFile = (f: File) => /^image\/(png|jpeg|webp)$/.test(f.type);
const filterImageFiles = (files: File[]) => {
  const valid = files.filter(isImageFile);
  return { valid, rejectedCount: files.length - valid.length };
};

async function extractRulesFromPdf(file: File): Promise<{ rules: BrandRules; warnings: string[] }> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(
      `PDF com ${(file.size / 1048576).toFixed(1)} MB. O limite é ~4 MB: comprima o arquivo ou exporte só as páginas de identidade (cores, tipografia, logo).`
    );
  }

  const res = await fetch('/api/extract-manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file
  });

  let data: { rules?: BrandRules; warnings?: string[]; error?: string; detail?: string } | null = null;
  try {
    data = await res.json();
  } catch {
    // resposta não-JSON
  }

  if (res.status === 404 && !data) {
    throw new Error(
      'Endpoint /api/extract-manual não encontrado. Em desenvolvimento local use `vercel dev` em vez de `npm run dev`.'
    );
  }
  if (!res.ok || !data?.rules) {
    const base = data?.error || `Falha na extração (HTTP ${res.status}).`;
    throw new Error(data?.detail ? `${base} Detalhe: ${data.detail}` : base);
  }
  return { rules: data.rules, warnings: data.warnings ?? [] };
}

async function extractRulesFromDesignSystemUrl(
  url: string
): Promise<{ rules: BrandRules; warnings: string[] }> {
  const res = await fetch('/api/extract-ds-url', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url })
  });

  let data: { rules?: BrandRules; warnings?: string[]; error?: string; detail?: string } | null = null;
  try {
    data = await res.json();
  } catch {
    // resposta não-JSON
  }

  if (res.status === 404 && !data) {
    throw new Error(
      'Endpoint /api/extract-ds-url não encontrado. Em desenvolvimento local use `vercel dev` em vez de `npm run dev`.'
    );
  }
  if (!res.ok || !data?.rules) {
    const base = data?.error || `Falha ao ler URL (HTTP ${res.status}).`;
    throw new Error(data?.detail ? `${base} Detalhe: ${data.detail}` : base);
  }
  return { rules: data.rules, warnings: data.warnings ?? [] };
}

export default function App() {
  const [sourceType, setSourceType] = useState<'file' | 'url'>('file');
  const [dsUrlInput, setDsUrlInput] = useState('');
  const [manualLoaded, setManualLoaded] = useState(false);
  const [customManualName, setCustomManualName] = useState<string | null>(null);
  const [rulesJsonText, setRulesJsonText] = useState(() =>
    JSON.stringify(EMPTY_BRAND_RULES, null, 2)
  );
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [showJsonDrawer, setShowJsonDrawer] = useState(false);
  const [useAiReading, setUseAiReading] = useState(false);
  const [manualXray, setManualXray] = useState<ManualXray | null>(null);
  const [manualFile, setManualFile] = useState<File | null>(null);
  const [manualStatus, setManualStatus] = useState<{
    state: 'idle' | 'loading' | 'ok' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });

  const [assets, setAssets] = useState<BatchAssetItem[]>([]);
  const [activeAssetId, setActiveAssetId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'single' | 'batch'>('single');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [hasAnalyzed, setHasAnalyzed] = useState(false);
  const [showBoundingBoxes, setShowBoundingBoxes] = useState(true);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null);
  const [copiedReport, setCopiedReport] = useState(false);

  const assetInputRef = useRef<HTMLInputElement>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);

  const activeRules = useMemo<BrandRules>(() => {
    try {
      const parsed: BrandRules = JSON.parse(rulesJsonText);
      setJsonError(null);
      return parsed;
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : String(err));
      return EMPTY_BRAND_RULES;
    }
  }, [rulesJsonText]);

  const activeAsset = useMemo(
    () => assets.find((a) => a.id === activeAssetId) || assets[0] || null,
    [assets, activeAssetId]
  );

  const runBatchAudit = async (targetAssets: BatchAssetItem[], rules: BrandRules) => {
    if (targetAssets.length === 0) return;
    const runId = ++runIdRef.current;
    setIsAnalyzing(true);
    setActiveAnnotationId(null);

    await new Promise((r) => setTimeout(r, 180));
    if (runId !== runIdRef.current) return;

    const evaluated = await Promise.all(
      targetAssets.map(async (item): Promise<BatchAssetItem> => {
        if (!item.dataUrl) {
          return { ...item, error: 'Imagem vazia.', result: null };
        }
        try {
          const img = await loadImage(item.dataUrl);
          const result = evaluateImageElement(img, rules);
          return { ...item, error: null, result };
        } catch (err) {
          return {
            ...item,
            error: err instanceof Error ? err.message : 'Erro ao ler imagem.',
            result: null
          };
        }
      })
    );

    if (runId !== runIdRef.current) return;
    setAssets(evaluated);
    setHasAnalyzed(true);
    setIsAnalyzing(false);
  };

  useEffect(() => {
    if (hasAnalyzed && assets.length > 0 && manualLoaded) {
      void runBatchAudit(assets, activeRules);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRules]);

  const handleManualFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (file) void processManualFile(file);
  };

  const processManualFile = async (file: File) => {
    if (file.name.toLowerCase().endsWith('.json')) {
      setManualXray(null);
      setManualFile(null);
      setCustomManualName(file.name);
      setManualLoaded(true);
      setManualStatus({ state: 'idle', message: '' });
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const parsed = JSON.parse(ev.target?.result as string);
          setRulesJsonText(JSON.stringify(parsed, null, 2));
        } catch {
          setJsonError('Arquivo JSON inválido. Verifique a estrutura no editor.');
        }
      };
      reader.readAsText(file);
      return;
    }

    setManualStatus({
      state: 'loading',
      message: useAiReading ? `Lendo ${file.name} com IA…` : `Lendo ${file.name}…`
    });
    try {
      let rules: BrandRules;
      let warnings: string[];
      let xray: ManualXray | null = null;
      if (useAiReading) {
        ({ rules, warnings } = await extractRulesFromPdf(file));
      } else {
        ({ rules, warnings, xray } = await extractManualFromPdfLocal(file, (done, total) =>
          setManualStatus({
            state: 'loading',
            message: `Lendo ${file.name}… página ${Math.min(done + 1, total)} de ${total}`
          })
        ));
      }
      setManualXray(xray);
      setManualFile(xray ? file : null);
      setCustomManualName(file.name);
      setManualLoaded(true);
      setRulesJsonText(JSON.stringify(rules, null, 2));
      setShowJsonDrawer(!xray);
      const intro = useAiReading
        ? 'Regras extraídas por IA. Revise o JSON antes de confiar no score.'
        : 'Leitura local concluída. Confira o Raio-X do manual abaixo e desmarque o que estiver errado.';
      if (xray) {
        window.setTimeout(() => document.getElementById('raio-x')?.scrollIntoView({ behavior: 'smooth' }), 150);
      }
      setManualStatus({ state: 'ok', message: [intro, ...warnings].join(' ') });
    } catch (err) {
      setManualStatus({ state: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleReadDesignSystemUrl = async () => {
    const trimmed = dsUrlInput.trim();
    if (!trimmed) return;
    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    setDsUrlInput(normalized);

    setManualStatus({
      state: 'loading',
      message: `Vasculhando Design System em ${normalized}…`
    });
    try {
      const { rules, warnings } = await extractRulesFromDesignSystemUrl(normalized);
      setManualXray(null);
      setManualFile(null);
      setCustomManualName(normalized);
      setManualLoaded(true);
      setRulesJsonText(JSON.stringify(rules, null, 2));
      setShowJsonDrawer(true);
      setManualStatus({
        state: 'ok',
        message: ['Tokens extraídos da URL pública. Revise o JSON se precisar ajustar.', ...warnings].join(' ')
      });
    } catch (err) {
      setManualStatus({ state: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleAssetsBatch = async (files: File[]) => {
    const valid = files.filter(isImageFile);
    if (valid.length === 0) return;

    const newItems: BatchAssetItem[] = await Promise.all(
      valid.map(async (file, idx) => ({
        id: `upload-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        sizeKb: Math.max(1, Math.round(file.size / 1024)),
        dataUrl: await readFileAsDataUrl(file),
        error: null,
        result: null
      }))
    );

    const nextAssets = [...assets, ...newItems];
    setAssets(nextAssets);
    if (!activeAssetId) {
      setActiveAssetId(newItems[0].id);
    }
    if (nextAssets.length > 1) {
      setViewMode('batch');
    }
  };

  const handleAssetInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    input.value = '';
    if (files.length > 0) void handleAssetsBatch(files);
  };

  const handleReset = () => {
    setManualXray(null);
    setManualFile(null);
    setManualLoaded(false);
    setCustomManualName(null);
    setDsUrlInput('');
    setRulesJsonText(JSON.stringify(EMPTY_BRAND_RULES, null, 2));
    setJsonError(null);
    setManualStatus({ state: 'idle', message: '' });
    setAssets([]);
    setActiveAssetId(null);
    setViewMode('single');
    setHasAnalyzed(false);
    setActiveAnnotationId(null);
    document.getElementById('enviar')?.scrollIntoView({ behavior: 'smooth' });
  };

  const batchSummary = useMemo(() => {
    const evaluated = assets.filter((a) => a.result);
    if (evaluated.length === 0) {
      return { count: 0, avgScore: 0, needsAdjustment: 0 };
    }
    const sum = evaluated.reduce((acc, item) => acc + (item.result?.totalScore ?? 0), 0);
    const needsAdjustment = evaluated.filter((item) => (item.result?.totalScore ?? 0) < 85).length;
    return {
      count: evaluated.length,
      avgScore: Math.round(sum / evaluated.length),
      needsAdjustment
    };
  }, [assets]);

  const handleCopyMarkdownReport = () => {
    const targets =
      viewMode === 'batch' && assets.length > 1
        ? assets.filter((a) => a.result)
        : activeAsset?.result
        ? [activeAsset]
        : [];
    if (targets.length === 0) return;

    const brandLabel = activeRules.brand || customManualName || 'Manual / DS carregado';
    const statusText = (score: number) =>
      score >= 85 ? 'aprovada' : score >= 65 ? 'precisa de ajustes' : 'reprovada';

    const md =
      targets.length === 1 && targets[0].result
        ? (() => {
            const item = targets[0];
            const r = item.result!;
            return [
              `## 🔍 Brand-o-checker Audit Report`,
              `- **Marca / Design System:** ${brandLabel}`,
              `- **Peça Analisada:** ${item.name} (${r.pixelData.dimensions.width}×${r.pixelData.dimensions.height}px)`,
              `- **Brand Score:** **${r.totalScore}%** (${statusText(r.totalScore)})`,
              ``,
              `### 🎨 Paleta Extraída`,
              ...r.pixelData.colors.map(
                (c) =>
                  `- \`${c.extractedHex}\` (${c.percentage}%) → Oficial mais próximo: \`${c.closestOfficial.hex}\` (${c.closestOfficial.name}) | Delta-E: \`${c.deltaE}\` ${c.isCompliant ? '✅' : '❌'}`
              ),
              ``,
              `### 📋 Diagnóstico`,
              ...r.checklist.map(
                (chk) =>
                  `- [${chk.status === 'pass' ? 'x' : ' '}] **${chk.title}** (\`${chk.metric}\`): ${chk.description}`
              )
            ].join('\n');
          })()
        : [
            `## 🔍 Brand-o-checker Batch Audit (${brandLabel})`,
            `- **Peças analisadas:** ${batchSummary.count}`,
            `- **Aderência média:** **${batchSummary.avgScore}%**`,
            `- **Com ajustes/atenção (<85%):** ${batchSummary.needsAdjustment}`,
            ``,
            `### Resumo por peça`,
            ...targets.map((item) => {
              const r = item.result!;
              return `- **${item.name}**: **${r.totalScore}%** (${statusText(r.totalScore)}) · Maior contraste: \`${r.pixelData.bestContrast}:1\``;
            })
          ].join('\n');

    navigator.clipboard.writeText(md);
    setCopiedReport(true);
    setTimeout(() => setCopiedReport(false), 2500);
  };

  const getStatusBadge = (status: Status) => {
    if (status === 'pass') {
      return {
        label: 'aprovada',
        className: 'bg-[#D5F0E2] text-[#12663F]',
        icon: <CheckCircle2 size={18} className="text-[#12663F] shrink-0 mt-0.5" />
      };
    }
    if (status === 'warn') {
      return {
        label: 'precisa de ajustes',
        className: 'bg-[#FBEBC8] text-[#7A5200]',
        icon: <AlertTriangle size={18} className="text-[#B7791F] shrink-0 mt-0.5" />
      };
    }
    return {
      label: 'reprovada',
      className: 'bg-[#F8D9D6] text-[#8C2620]',
      icon: <XCircle size={18} className="text-[#8C2620] shrink-0 mt-0.5" />
    };
  };

  const getScoreChipClass = (score: number) => {
    if (score >= 85) return 'bg-[#D5F0E2] text-[#12663F]';
    if (score >= 65) return 'bg-[#FBEBC8] text-[#7A5200]';
    return 'bg-[#F8D9D6] text-[#8C2620]';
  };

  const readyToAnalyze = manualLoaded && assets.length > 0 && !jsonError;
  const activeResult = activeAsset?.result || null;
  const overallStatus: Status | null = activeResult
    ? activeResult.totalScore >= 85
      ? 'pass'
      : activeResult.totalScore >= 65
      ? 'warn'
      : 'fail'
    : null;

  const statusHelperText = useMemo(() => {
    if (isAnalyzing) {
      return `Analisando ${assets.length} ${assets.length === 1 ? 'peça' : 'peças'}…`;
    }
    if (!manualLoaded && assets.length === 0) {
      return 'Envie o manual (ou URL do DS) e ao menos uma peça.';
    }
    if (!manualLoaded) {
      return 'Falta carregar o manual ou ler a URL do Design System.';
    }
    if (assets.length === 0) {
      return 'Falta enviar ao menos uma peça.';
    }
    if (jsonError) {
      return 'Corrija o JSON das regras para analisar.';
    }
    return `Tudo certo. Pronto para analisar ${assets.length} ${assets.length === 1 ? 'peça' : 'peças'}.`;
  }, [isAnalyzing, manualLoaded, assets.length, jsonError]);

  return (
    <div className="min-h-screen bg-[#F1F0E4] text-[#0B2E25]">
      <nav>
        <div className="max-w-[1200px] mx-auto px-5 sm:px-10 h-20 flex items-center justify-between gap-4">
          <a href="#" className="inline-flex items-center gap-2.5 font-semibold tracking-[-0.02em] text-[#0B2E25]">
            <span className="w-[22px] h-[22px] rounded-full bg-[#0C3B2E] relative inline-block">
              <span className="absolute inset-[7px] rounded-full bg-[#F1F0E4] block" />
            </span>
            <span>Brand-o-checker</span>
          </a>

          <ul className="hidden md:flex items-center gap-[30px] list-none text-[14px] text-[#5B6F67]">
            <li>
              <a href="#enviar" className="hover:text-[#0B2E25] transition-colors">
                Como usar
              </a>
            </li>
            <li>
              <a href="#diagnostico" className="hover:text-[#0B2E25] transition-colors">
                Diagnóstico
              </a>
            </li>
          </ul>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowJsonDrawer(!showJsonDrawer)}
              className={`hidden sm:inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-[13.5px] font-medium transition-colors ${
                showJsonDrawer
                  ? 'bg-[#E7E3FB] text-[#0B2E25]'
                  : 'bg-[#E8E7D5] text-[#0B2E25] hover:bg-[#dedcc7]'
              }`}
            >
              <Code2 size={15} />
              <span>Regras JSON</span>
            </button>

            <a
              href="#enviar"
              className="inline-flex items-center gap-3.5 pl-[22px] pr-[6px] py-[6px] rounded-full bg-[#0C3B2E] text-white text-[14px] font-medium hover:bg-[#0f4a39] transition-colors"
            >
              <span>Enviar arquivos</span>
              <span className="w-[34px] h-[34px] rounded-full bg-[#BEB0F3] text-[#0C3B2E] grid place-items-center">
                <ArrowRight size={16} />
              </span>
            </a>
          </div>
        </div>
      </nav>

      {showJsonDrawer && (
        <div className="border-y border-[#D9D8C6] bg-[#E8E7D5]">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-10 py-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <span className="text-[14px] font-medium text-[#0B2E25]">
                Regras do manual / Design System em JSON
              </span>
              <div className="flex items-center gap-3 text-[13px]">
                {jsonError ? (
                  <span className="text-[#8C2620] font-medium">JSON inválido: {jsonError}</span>
                ) : (
                  <span className="text-[#12663F] font-medium">JSON válido</span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setManualLoaded(true);
                    if (!customManualName) setCustomManualName('regras-personalizadas.json');
                    setShowJsonDrawer(false);
                  }}
                  className="text-[#0B2E25] font-medium underline underline-offset-4"
                >
                  Aplicar e fechar
                </button>
              </div>
            </div>
            <textarea
              value={rulesJsonText}
              onChange={(e) => {
                setRulesJsonText(e.target.value);
                setManualLoaded(true);
              }}
              rows={10}
              spellCheck={false}
              className="w-full bg-white text-[#0B2E25] border border-[#0B2E25]/20 rounded-[18px] p-4 font-mono text-xs focus:outline-none focus:border-[#0C3B2E] leading-relaxed"
            />
          </div>
        </div>
      )}

      <main className="max-w-[1200px] mx-auto px-5 sm:px-10">
        <section
          id="enviar"
          className="grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-8 lg:gap-[72px] items-center pt-6 pb-16 lg:pb-24"
        >
          <div>
            <span className="inline-block bg-[#D3E7F7] text-[#0B2E25] px-[14px] py-[5px] rounded-full text-[13px] font-medium mb-[22px]">
              Prova de conceito
            </span>

            <h1 className="font-light tracking-[-0.035em] leading-[1.04] text-[clamp(38px,5.2vw,68px)] max-w-[12em]">
              Confira se a sua peça segue o manual de marca
            </h1>

            <p className="mt-6 mb-8 max-w-[34em] text-[#5B6F67] text-[17px]">
              Envie o manual (PDF/JSON) ou cole a URL pública do seu Design System, suba as peças e receba um diagnóstico de aderência cromática e contraste.
            </p>

            <ol className="list-none p-0 m-0 grid gap-3 mb-7">
              <li className="flex items-center gap-3.5 text-[16px]">
                <span className="w-7 h-7 rounded-full bg-[#0C3B2E] text-white text-[13px] font-medium grid place-items-center shrink-0">
                  1
                </span>
                <span>Envie o manual (PDF/JSON) ou informe a URL do Design System.</span>
              </li>
              <li className="flex items-center gap-3.5 text-[16px]">
                <span className="w-7 h-7 rounded-full bg-[#0C3B2E] text-white text-[13px] font-medium grid place-items-center shrink-0">
                  2
                </span>
                <span>Envie uma ou várias peças em PNG, JPG ou WebP.</span>
              </li>
              <li className="flex items-center gap-3.5 text-[16px]">
                <span className="w-7 h-7 rounded-full bg-[#0C3B2E] text-white text-[13px] font-medium grid place-items-center shrink-0">
                  3
                </span>
                <span>Clique em Analisar e leia o diagnóstico.</span>
              </li>
            </ol>

            <p className="text-[14px] text-[#5B6F67] max-w-[34em]">
              Medido nos pixels: cores dominantes, posição média e contraste WCAG. Estimado ou dependente de IA: presença da logo e tipografia.
            </p>
          </div>

          <div className="bg-[#E8E7D5] rounded-[28px] p-5 sm:p-6 grid gap-3.5">
            <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
              <h2 className="text-[22px] font-medium tracking-[-0.02em]">Seus arquivos</h2>
              {(manualLoaded || assets.length > 0) && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-[12.5px] text-[#5B6F67] hover:text-[#0B2E25] underline underline-offset-4"
                >
                  Limpar tudo
                </button>
              )}
            </div>

            {/* SELETOR DE FONTE: ARQUIVO VS URL DO DESIGN SYSTEM */}
            <div className="inline-flex bg-[#dcdbc6] rounded-full p-1 w-fit" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={sourceType === 'file'}
                onClick={() => setSourceType('file')}
                className={`px-3.5 py-1 rounded-full text-[12.5px] font-medium transition-colors ${
                  sourceType === 'file' ? 'bg-[#0C3B2E] text-white' : 'text-[#5B6F67] hover:text-[#0B2E25]'
                }`}
              >
                Arquivo (PDF / JSON)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={sourceType === 'url'}
                onClick={() => setSourceType('url')}
                className={`px-3.5 py-1 rounded-full text-[12.5px] font-medium transition-colors ${
                  sourceType === 'url' ? 'bg-[#0C3B2E] text-white' : 'text-[#5B6F67] hover:text-[#0B2E25]'
                }`}
              >
                URL do Design System
              </button>
            </div>

            {sourceType === 'file' ? (
              <>
                <UploadDropzone
                  tone="emerald"
                  icon={<FileText size={19} />}
                  title="Manual de marca"
                  hint="PDF ou JSON, um arquivo"
                  accept={isManualFile}
                  rejectMessage="Formato não suportado. Envie um .pdf ou .json."
                  onFile={(f) => void processManualFile(f)}
                  onBrowse={() => manualInputRef.current?.click()}
                  busy={manualStatus.state === 'loading'}
                  busyLabel={manualStatus.message}
                  loadedLabel={customManualName}
                />
                <input
                  ref={manualInputRef}
                  type="file"
                  accept=".pdf,.json"
                  onChange={handleManualFileUpload}
                  className="hidden"
                />

                <label className="flex items-center gap-2 px-2 text-[12.5px] text-[#5B6F67] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={useAiReading}
                    onChange={(e) => setUseAiReading(e.target.checked)}
                    className="accent-[#0C3B2E] rounded"
                  />
                  <span>Usar leitura de PDF por IA (sem marcar: leitura local gratuita de tokens)</span>
                </label>
              </>
            ) : (
              <div className="bg-white rounded-[20px] p-4 grid gap-2.5 border border-[#0C3B2E]/15">
                <div className="flex items-center gap-2 text-[14.5px] font-medium text-[#0B2E25]">
                  <span className="w-8 h-8 rounded-xl bg-[#D5F0E2] text-[#0C3B2E] grid place-items-center shrink-0">
                    <Globe size={17} />
                  </span>
                  <div>
                    <div>URL pública do Design System</div>
                    <div className="text-[12px] font-normal text-[#5B6F67]">
                      Lê variáveis CSS, tokens JSON, cores e fontes de páginas públicas
                    </div>
                  </div>
                </div>

                <div className="flex gap-2">
                  <input
                    type="url"
                    value={dsUrlInput}
                    onChange={(e) => setDsUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleReadDesignSystemUrl();
                      }
                    }}
                    placeholder="https://designsystem.suamarca.com.br"
                    className="flex-1 min-w-0 bg-[#F1F0E4] text-[#0B2E25] placeholder:text-[#5B6F67]/70 px-3.5 py-2 rounded-full text-[13.5px] border border-[#0B2E25]/15 focus:outline-none focus:border-[#0C3B2E]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleReadDesignSystemUrl()}
                    disabled={!dsUrlInput.trim() || manualStatus.state === 'loading'}
                    className="px-4 py-2 rounded-full bg-[#0C3B2E] text-white text-[13px] font-medium hover:bg-[#0f4a39] transition-colors disabled:opacity-40 shrink-0"
                  >
                    {manualStatus.state === 'loading' ? 'Lendo…' : 'Ler URL'}
                  </button>
                </div>

                {manualLoaded && customManualName && (
                  <div className="text-[12px] text-[#12663F] font-medium truncate">
                    Carregado: {customManualName}
                  </div>
                )}
              </div>
            )}

            {manualStatus.state !== 'idle' && manualStatus.state !== 'loading' && (
              <div
                className={`px-3.5 py-2.5 rounded-[16px] text-[12.5px] ${
                  manualStatus.state === 'error'
                    ? 'bg-[#F8D9D6] text-[#8C2620]'
                    : 'bg-[#FBEBC8] text-[#7A5200]'
                }`}
              >
                {manualStatus.message}
              </div>
            )}

            <UploadDropzone
              tone="sky"
              icon={<ImageIcon size={19} />}
              title="Peças para analisar"
              hint="PNG, JPG ou WebP, uma ou várias"
              accept={isImageFile}
              acceptFiles={filterImageFiles}
              rejectMessage="Formato não suportado. Envie PNG, JPG ou WebP."
              onFile={(f) => void handleAssetsBatch([f])}
              onFiles={(fs) => void handleAssetsBatch(fs)}
              onBrowse={() => assetInputRef.current?.click()}
              loadedItems={assets.map((a) => a.name)}
            />
            <input
              ref={assetInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              onChange={handleAssetInputChange}
              className="hidden"
            />

            <div className="flex items-center gap-4 flex-wrap px-1 pt-1">
              <button
                type="button"
                onClick={() => {
                  void runBatchAudit(assets, activeRules);
                  document.getElementById('diagnostico')?.scrollIntoView({ behavior: 'smooth' });
                }}
                disabled={isAnalyzing || !readyToAnalyze}
                className="inline-flex items-center gap-3.5 pl-[22px] pr-[6px] py-[6px] rounded-full bg-[#0C3B2E] text-white text-[14px] font-medium hover:bg-[#0f4a39] transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span>
                  {isAnalyzing
                    ? 'Analisando…'
                    : assets.length > 1
                    ? `Analisar ${assets.length} peças`
                    : 'Analisar'}
                </span>
                <span className="w-[34px] h-[34px] rounded-full bg-[#BEB0F3] text-[#0C3B2E] grid place-items-center">
                  {isAnalyzing ? <RefreshCw size={15} className="animate-spin" /> : <ArrowRight size={16} />}
                </span>
              </button>

              <span className="text-[13.5px] text-[#5B6F67]" role="status">
                {statusHelperText}
              </span>
            </div>
          </div>
        </section>
      </main>

      {manualXray && (
        <section id="raio-x" className="border-t border-[#D9D8C6] pt-[72px] pb-16">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-10">
            <ManualXrayPanel
              xray={manualXray}
              file={manualFile}
              rules={activeRules}
              onRulesChange={(next) => setRulesJsonText(JSON.stringify(next, null, 2))}
            />
          </div>
        </section>
      )}

      <section id="diagnostico" className="border-t border-[#D9D8C6] pt-[72px] pb-20">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-10">
          <div className="flex justify-between items-end gap-5 flex-wrap mb-7">
            <h2 className="font-light tracking-[-0.035em] leading-[1.04] text-[clamp(30px,3.6vw,46px)]">
              Diagnóstico
            </h2>

            {hasAnalyzed && (
              <div className="flex items-center gap-3 flex-wrap">
                {assets.length > 1 && (
                  <div className="inline-flex bg-[#E8E7D5] rounded-full p-1" role="group" aria-label="Modo de exibição">
                    <button
                      type="button"
                      onClick={() => setViewMode('single')}
                      className={`px-4 py-1.5 rounded-full text-[13.5px] font-medium transition-colors ${
                        viewMode === 'single' ? 'bg-[#0C3B2E] text-white' : 'text-[#5B6F67]'
                      }`}
                    >
                      Uma peça
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('batch')}
                      className={`px-4 py-1.5 rounded-full text-[13.5px] font-medium transition-colors ${
                        viewMode === 'batch' ? 'bg-[#0C3B2E] text-white' : 'text-[#5B6F67]'
                      }`}
                    >
                      Lote de {assets.length}
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setShowBoundingBoxes(!showBoundingBoxes)}
                  className="px-4 py-2 rounded-full bg-[#E8E7D5] text-[#0B2E25] text-[13.5px] font-medium hover:bg-[#dedcc7] transition-colors"
                >
                  {showBoundingBoxes ? 'Ocultar pins de cor' : 'Mostrar pins de cor'}
                </button>

                {activeResult && (
                  <button
                    type="button"
                    onClick={handleCopyMarkdownReport}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-[#0B2E25] text-[13.5px] font-medium hover:bg-[#E8E7D5] transition-colors"
                  >
                    {copiedReport ? (
                      <>
                        <Check size={15} className="text-[#12663F]" />
                        <span className="text-[#12663F]">Relatório copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy size={15} />
                        <span>Copiar relatório (.md)</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={handleReset}
                  className="text-[14px] text-[#5B6F67] hover:text-[#0B2E25] underline underline-offset-4"
                >
                  Recomeçar
                </button>
              </div>
            )}
          </div>

          {!hasAnalyzed ? (
            <div className="bg-white/75 border border-dashed border-[#0B2E25]/25 rounded-[28px] p-10 sm:p-16 text-center">
              <div className="w-12 h-12 rounded-2xl bg-[#E8E7D5] text-[#0C3B2E] grid place-items-center mx-auto mb-5">
                <Upload size={22} />
              </div>
              <h3 className="text-[22px] font-medium tracking-[-0.02em] text-[#0B2E25]">
                Nenhuma peça analisada ainda
              </h3>
              <p className="text-[15px] text-[#5B6F67] max-w-[34em] mx-auto mt-2 mb-7">
                Suba o manual de marca ou informe a URL do Design System acima, adicione as imagens e clique em{' '}
                <strong className="font-medium text-[#0B2E25]">Analisar</strong> para ver o cálculo de Delta-E, contraste WCAG e os pins de cor sobre cada peça.
              </p>
              <a
                href="#enviar"
                className="inline-flex items-center gap-3.5 pl-[22px] pr-[6px] py-[6px] rounded-full bg-[#0C3B2E] text-white text-[14px] font-medium hover:bg-[#0f4a39] transition-colors"
              >
                <span>Ir para envio de arquivos</span>
                <span className="w-[34px] h-[34px] rounded-full bg-[#BEB0F3] text-[#0C3B2E] grid place-items-center">
                  <ArrowRight size={16} />
                </span>
              </a>
            </div>
          ) : (
            <>
              {viewMode === 'batch' && assets.length > 1 && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 mb-3.5">
                  <div className="bg-[#E8E7D5] rounded-[24px] p-6 min-h-[136px] flex flex-col justify-between">
                    <b className="font-light tracking-[-0.03em] leading-none text-[clamp(34px,4vw,48px)]">
                      {batchSummary.count}
                    </b>
                    <span className="text-[14px] text-[#5B6F67]">peças analisadas</span>
                  </div>

                  <div className="bg-[#0C3B2E] text-white rounded-[24px] p-6 min-h-[136px] flex flex-col justify-between">
                    <b className="font-light tracking-[-0.03em] leading-none text-[clamp(34px,4vw,48px)]">
                      {batchSummary.avgScore}%
                    </b>
                    <span className="text-[14px] text-white/80">
                      de aderência média
                      {activeRules.brand ? ` (${activeRules.brand})` : ''}
                    </span>
                  </div>

                  <div className="bg-[#E7E3FB] rounded-[24px] p-6 min-h-[136px] flex flex-col justify-between">
                    <b className="font-light tracking-[-0.03em] leading-none text-[clamp(34px,4vw,48px)]">
                      {batchSummary.needsAdjustment}
                    </b>
                    <span className="text-[14px] text-[#5B6F67]">
                      peças abaixo de 85% (ajustes ou atenção)
                    </span>
                  </div>
                </div>
              )}

              <div
                className={`grid gap-3.5 items-start ${
                  viewMode === 'batch' && assets.length > 1
                    ? 'grid-cols-1 lg:grid-cols-[300px_1fr]'
                    : 'grid-cols-1'
                }`}
              >
                {viewMode === 'batch' && assets.length > 1 && (
                  <div className="grid gap-2">
                    {assets.map((item) => {
                      const isSelected = item.id === activeAsset?.id;
                      const score = item.result?.totalScore ?? null;
                      const c1 = item.result?.pixelData.colors[0]?.extractedHex || '#0C3B2E';
                      const c2 = item.result?.pixelData.colors[1]?.extractedHex || '#BEB0F3';
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setActiveAssetId(item.id);
                            setActiveAnnotationId(null);
                          }}
                          className={`w-full flex items-center gap-3 p-2.5 rounded-[16px] text-left text-[14px] transition-colors ${
                            isSelected
                              ? 'bg-white ring-[1.5px] ring-[#0C3B2E]'
                              : 'bg-white/60 hover:bg-white'
                          }`}
                        >
                          <span
                            className="w-11 h-11 rounded-[10px] shrink-0 block"
                            style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
                          />
                          <span className="truncate font-medium text-[#0B2E25]">{item.name}</span>
                          {score !== null && (
                            <span
                              className={`ml-auto text-[12.5px] font-semibold px-2.5 py-0.5 rounded-full shrink-0 ${getScoreChipClass(
                                score
                              )}`}
                            >
                              {score}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="bg-white rounded-[24px] p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-6 items-start">
                  <div>
                    {!activeAsset?.dataUrl || activeAsset?.error ? (
                      <div className="rounded-[16px] bg-[#F1F0E4] p-8 text-center">
                        <p className="text-[15px] font-medium">
                          {activeAsset?.error || 'Não foi possível exibir a imagem.'}
                        </p>
                      </div>
                    ) : (
                      <DeviationViewer
                        src={activeAsset.dataUrl}
                        alt={activeAsset.name}
                        palette={activeRules.palette?.colors ?? []}
                        toleranceDeltaE={activeRules.palette?.toleranceDeltaE ?? 14}
                      >
                        {showBoundingBoxes &&
                          activeResult?.annotations?.map((ann) => {
                            const active = activeAnnotationId === ann.id;
                            const pinStyle =
                              ann.type === 'fail'
                                ? 'bg-[#FF8A80] text-[#4B0F0B] border-[#4B0F0B]/30'
                                : ann.type === 'warn'
                                ? 'bg-[#FFD166] text-[#4A3300] border-[#4A3300]/30'
                                : 'bg-white text-[#0B2E25] border-[#0B2E25]/25';

                            return (
                              <button
                                key={ann.id}
                                type="button"
                                onClick={() => setActiveAnnotationId(active ? null : ann.id)}
                                style={{
                                  top: ann.box.top,
                                  left: ann.box.left
                                }}
                                className={`-translate-x-1/2 -translate-y-1/2 absolute inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold whitespace-nowrap transition-transform ${pinStyle} ${
                                  active ? 'scale-110 ring-2 ring-[#0C3B2E] z-20' : 'z-10 hover:scale-105'
                                }`}
                              >
                                <MapPin size={11} />
                                <span>{ann.label}</span>
                              </button>
                            );
                          })}
                      </DeviationViewer>
                    )}

                    {activeResult && activeResult.annotations.length > 0 && (
                      <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {activeResult.annotations.map((ann) => {
                          const active = activeAnnotationId === ann.id;
                          return (
                            <button
                              key={ann.id}
                              type="button"
                              onClick={() => {
                                setShowBoundingBoxes(true);
                                setActiveAnnotationId(active ? null : ann.id);
                              }}
                              className={`text-left p-3 rounded-[14px] transition-colors ${
                                active
                                  ? 'bg-[#0C3B2E] text-white'
                                  : 'bg-[#F1F0E4] text-[#0B2E25] hover:bg-[#E8E7D5]'
                              }`}
                            >
                              <div className="text-[13px] font-medium">{ann.label}</div>
                              <div
                                className={`text-[12px] mt-0.5 ${
                                  active ? 'text-white/80' : 'text-[#5B6F67]'
                                }`}
                              >
                                {ann.detail}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="py-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="text-[20px] font-medium tracking-[-0.02em]">
                        {activeAsset?.name}
                      </h3>
                      {activeResult && overallStatus && (
                        <span
                          className={`text-[12.5px] font-semibold px-2.5 py-0.5 rounded-full ${
                            getStatusBadge(overallStatus).className
                          }`}
                        >
                          {activeResult.totalScore}, {getStatusBadge(overallStatus).label}
                        </span>
                      )}
                    </div>

                    {activeResult && (
                      <>
                        <ul className="list-none p-0 grid gap-3 my-5">
                          {activeResult.checklist.map((item) => {
                            const badge = getStatusBadge(item.status);
                            return (
                              <li key={item.id} className="grid grid-cols-[22px_1fr] gap-2.5 text-[14.5px]">
                                {badge.icon}
                                <div>
                                  <b className="font-medium text-[#0B2E25]">{item.title}</b>{' '}
                                  <span className="inline text-[12.5px] text-[#5B6F67]">
                                    ({item.metric})
                                  </span>
                                  <span className="block text-[#5B6F67] text-[13.5px] mt-0.5">
                                    {item.description}
                                  </span>
                                </div>
                              </li>
                            );
                          })}
                        </ul>

                        <div className="flex gap-2 flex-wrap" aria-label="Cores extraídas da peça">
                          {activeResult.pixelData.colors.map((c, idx) => (
                            <div
                              key={idx}
                              className="inline-flex items-center gap-[7px] text-[12.5px] bg-[#F1F0E4] rounded-full py-1 pl-[5px] pr-2.5"
                            >
                              <span
                                className="w-[18px] h-[18px] rounded-full border border-black/15 inline-block"
                                style={{ backgroundColor: c.extractedHex }}
                              />
                              <span>
                                {c.extractedHex} ΔE {c.deltaE}
                              </span>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      <section className="max-w-[1200px] mx-auto px-5 sm:px-10 mb-[72px]">
        <div className="bg-[#BEB0F3] rounded-[32px] p-8 sm:p-16 text-center">
          <h2 className="font-light tracking-[-0.035em] leading-[1.04] text-[clamp(28px,3.6vw,44px)] mb-3.5">
            Isto é uma prova de conceito
          </h2>
          <p className="max-w-[34em] mx-auto text-[16px] text-[#0B2E25]">
            Esta ferramenta testa a conferência automatizada de peças contra regras de marca. Revise sempre o JSON extraído antes de tomar decisões críticas.
          </p>
        </div>
      </section>

      <footer className="bg-[#0C3B2E] text-[#F1F0E4] rounded-t-[32px] pt-8 overflow-hidden">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-10">
          <div className="flex justify-between gap-4 flex-wrap text-[13.5px] opacity-80">
            <span>© 2026 Brand-o-checker</span>
            <span>Prova de conceito</span>
          </div>
          <div
            aria-hidden="true"
            className="font-light tracking-[-0.05em] leading-[0.9] whitespace-nowrap mt-7 -mb-[0.06em] text-[clamp(44px,11vw,160px)]"
          >
            Brand-o-checker
          </div>
        </div>
      </footer>
    </div>
  );
}