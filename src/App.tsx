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
  ArrowUpRight,
  Code2,
  MapPin,
  Upload,
  Globe,
  Info,
  Download,
  Sparkles
} from 'lucide-react';
import type {
  Status,
  PaletteColor,
  BrandRules,
  TypographyAnalysis,
  Annotation,
  ChecklistItem,
  AnalysisResult
} from './types';
import { extractManualFromPdfLocal } from './lib/pdfLocal';
import type { ManualXray } from './lib/manualXray';
import PieceReview from './components/PieceReview';
import StyleGuidePanel from './components/StyleGuidePanel';
import type { StyleGuide } from './types';
import UploadDropzone from './components/UploadDropzone';
import DeviationViewer from './components/DeviationViewer';
import ManualXrayPanel from './components/ManualXray';
import MeasurementPanel from './components/MeasurementPanel';
import { analyzeDeviation } from './lib/deviation';
import { buildAudit, DEFAULT_TOLERANCE_DE } from './lib/audit';
import { deltaE2000, parseHex, srgbToLab, toHex, wcagRatio } from './lib/color';
import { SCORE_LABEL, SCORE_PASS, scoreStatus } from './lib/score';
import { buildSample } from './lib/sample';

const GITHUB_REPO_URL = 'https://github.com/Will-jr1/brand-o-checker';

function GitHubIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className="shrink-0"
    >
      <path d="M12 0.5C5.37 0.5 0 5.87 0 12.5c0 5.3 3.44 9.8 8.21 11.39.6.11.82-.26.82-.58 0-.29-.01-1.05-.02-2.06-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.49.99.11-.78.42-1.3.76-1.6-2.66-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.12-.3-.54-1.52.12-3.17 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.65.24 2.87.12 3.17.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.62-5.48 5.92.43.37.81 1.1.81 2.22 0 1.61-.01 2.9-.01 3.3 0 .32.22.7.83.58C20.57 22.3 24 17.8 24 12.5 24 5.87 18.63 0.5 12 0.5Z" />
    </svg>
  );
}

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
    toleranceDeltaE: DEFAULT_TOLERANCE_DE,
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

// CIEDE2000 e WCAG vêm de lib/color: a mesma matemática do mapa de desvios e da nota.
function calculateDeltaE(hex1: string, hex2: string): number {
  const a = parseHex(hex1);
  const b = parseHex(hex2);
  if (!a || !b) return 100;
  return Math.round(deltaE2000(srgbToLab(...a), srgbToLab(...b)) * 10) / 10;
}

function calculateWcagContrast(hex1: string, hex2: string): number {
  const a = parseHex(hex1);
  const b = parseHex(hex2);
  if (!a || !b) return 1;
  return Math.round(wcagRatio(a, b) * 100) / 100;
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
      const hex = toHex(c.rSum / c.count, c.gSum / c.count, c.bSum / c.count);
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
    const existing = merged.find((m) => calculateDeltaE(m.hex, cluster.hex) < 6);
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
  const toleranceDeltaE = rules.palette?.toleranceDeltaE ?? DEFAULT_TOLERANCE_DE;
  const minWcag = rules.contrast?.minWcagRatio ?? 4.5;

  const pixelData = extractDominantColorsWithPositions(img, officialPalette, toleranceDeltaE);
  const deviation = analyzeDeviation(img, officialPalette, toleranceDeltaE, 640, minWcag);
  const audit = buildAudit(deviation, rules, pixelData);

  const hasPaletteRules = officialPalette.length > 0;

  const typographyAnalysis: TypographyAnalysis = {
    detectedStyle: 'Sem leitura de glifo no modo local',
    confidence: 65,
    matchStatus: 'warn',
    hierarchyRatio: `Mín. ${rules.typography?.minHierarchyRatio || 2.0}x no manual`,
    note: rules.typography?.primaryFont
      ? `Manual / DS especifica ${rules.typography.primaryFont}. No modo local sem OCR, a família tipográfica em raster não é inferida automaticamente.`
      : 'Nenhuma família tipográfica definida nas regras e sem leitura automática de glifo no modo local.'
  };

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
        ? `Cor extraída ocupando ${c.percentage}% da área. Adicione tokens de cor para calcular ΔE2000.`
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

  const unmeasured: ChecklistItem[] = [
    {
      id: 'chk-logo',
      pillar: 'Identidade',
      title: 'Presença da marca e área de respiro',
      status: 'warn',
      metric: 'Fora do escopo local',
      description:
        'A inspeção local por pixel não detecta assinatura visual nem malha de proteção sem visão computacional.',
      measured: false
    },
    {
      id: 'chk-typo',
      pillar: 'Tipografia',
      title: 'Tipografia e hierarquia',
      status: typographyAnalysis.matchStatus,
      metric: typographyAnalysis.detectedStyle,
      description: typographyAnalysis.note,
      measured: false
    },
    {
      id: 'chk-art',
      pillar: 'Estético & verbal',
      title: 'Direção de arte & tom de voz',
      status: 'warn',
      metric:
        rules.artDirection?.style || rules.artDirection?.toneOfVoice
          ? 'Diretriz registrada, revisão manual'
          : 'Sem diretriz registrada',
      description:
        rules.artDirection?.style ||
        rules.artDirection?.toneOfVoice ||
        'Nenhuma diretriz verbal ou de direção de arte encontrada nas regras.',
      measured: false
    }
  ];

  return {
    totalScore: audit.totalScore,
    pillars: audit.pillars,
    measurements: audit.measurements,
    pixelData: {
      colors: pixelData.colors.map(({ pinXPercent: _px, pinYPercent: _py, ...rest }) => rest),
      bestContrast: pixelData.bestContrast,
      contrastPair: pixelData.contrastPair,
      dimensions: pixelData.dimensions
    },
    typographyAnalysis,
    annotations,
    checklist: [...audit.checklist, ...unmeasured],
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

async function extractRulesFromPdf(file: File): Promise<{ rules: BrandRules; warnings: string[]; styleGuide?: StyleGuide }> {
  if (file.size > MAX_PDF_BYTES) {
    throw new Error(
      `PDF com ${(file.size / 1048576).toFixed(1)} MB. O limite é ~4 MB: comprima o arquivo ou exporte apenas as páginas de identidade (cores, tipografia, logo).`
    );
  }

  const res = await fetch('/api/extract-manual', {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: file
  });

  let data: { styleGuide?: StyleGuide; rules?: BrandRules; warnings?: string[]; error?: string; detail?: string } | null = null;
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
  return { rules: data.rules, warnings: data.warnings ?? [], styleGuide: data.styleGuide };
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
  const [showJsonDrawer, setShowJsonDrawer] = useState(false);
  const [useAiReading, setUseAiReading] = useState(false);
  const [manualXray, setManualXray] = useState<ManualXray | null>(null);
  const [styleGuide, setStyleGuide] = useState<{ guide: StyleGuide; file: File } | null>(null);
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

  const { activeRules, jsonError } = useMemo<{
    activeRules: BrandRules;
    jsonError: string | null;
  }>(() => {
    try {
      const parsed: BrandRules = JSON.parse(rulesJsonText);
      return { activeRules: parsed, jsonError: null };
    } catch (err) {
      return {
        activeRules: EMPTY_BRAND_RULES,
        jsonError: err instanceof Error ? err.message : String(err)
      };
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
    if (hasAnalyzed && assets.length > 0 && manualLoaded && !jsonError) {
      void runBatchAudit(assets, activeRules);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRules, jsonError]);

  const handleManualFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (file) void processManualFile(file);
  };

  const processManualFile = async (file: File) => {
    if (file.name.toLowerCase().endsWith('.json')) {
      setManualXray(null);
      setStyleGuide(null);
      setManualFile(null);
      setCustomManualName(file.name);
      setManualLoaded(true);
      setManualStatus({ state: 'idle', message: '' });
      const reader = new FileReader();
      reader.onload = (ev) => {
        const raw = String(ev.target?.result ?? '');
        try {
          const parsed = JSON.parse(raw);
          setRulesJsonText(JSON.stringify(parsed, null, 2));
        } catch {
          setRulesJsonText(raw);
          setShowJsonDrawer(true);
        }
      };
      reader.readAsText(file);
      return;
    }

    setStyleGuide(null);
    setManualStatus({
      state: 'loading',
      message: useAiReading ? `Extraindo ${file.name} via IA…` : `Indexando ${file.name} localmente…`
    });
    try {
      let rules: BrandRules;
      let warnings: string[];
      let xray: ManualXray | null = null;
      if (useAiReading) {
        // IA e leitura local em paralelo: a local alimenta o Raio-X e não derruba a IA se falhar
        const [ai, local] = await Promise.all([
          extractRulesFromPdf(file),
          extractManualFromPdfLocal(file).catch(() => null)
        ]);
        ({ rules, warnings } = ai);
        if (ai.styleGuide) setStyleGuide({ guide: ai.styleGuide, file });
        if (local) {
          const names = new Map(ai.rules.palette?.colors?.map((c) => [c.hex.toUpperCase(), c.name]));
          xray = {
            ...local.xray,
            colors: local.xray.colors.map((c) => ({ ...c, name: names.get(c.hex) ?? c.name }))
          };
          rules = { ...rules, provenance: local.rules.provenance };
        }
      } else {
        ({ rules, warnings, xray } = await extractManualFromPdfLocal(file, (done, total) =>
          setManualStatus({
            state: 'loading',
            message: `Indexando ${file.name} · página ${Math.min(done + 1, total)}/${total}`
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
        ? 'Tokens extraídos via IA. Revise o schema JSON antes de consolidar o score.'
        : 'Extração local concluída. Valide os tokens no Raio-X abaixo antes da auditoria.';
      if (xray) {
        window.setTimeout(
          () => document.getElementById('raio-x')?.scrollIntoView({ behavior: 'smooth' }),
          150
        );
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
      message: `Inspecionando tokens em ${normalized}…`
    });
    try {
      const { rules, warnings } = await extractRulesFromDesignSystemUrl(normalized);
      setManualXray(null);
      setStyleGuide(null);
      setManualFile(null);
      setCustomManualName(normalized);
      setManualLoaded(true);
      setRulesJsonText(JSON.stringify(rules, null, 2));
      setShowJsonDrawer(true);
      setManualStatus({
        state: 'ok',
        message: [
          'Tokens públicos carregados. Revise o JSON se desejar calibrar pesos ou tolerância.',
          ...warnings
        ].join(' ')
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
    // Já existe um diagnóstico na tela: as peças novas entram nele em vez de ficarem sem nota.
    if (hasAnalyzed && manualLoaded && !jsonError) {
      void runBatchAudit(nextAssets, activeRules);
    }
  };

  const handleAssetInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    input.value = '';
    if (files.length > 0) void handleAssetsBatch(files);
  };

  const handleRemoveAsset = (id: string) => {
    const next = assets.filter((a) => a.id !== id);
    setAssets(next);
    setActiveAnnotationId(null);
    if (activeAssetId === id) setActiveAssetId(next[0]?.id ?? null);
    if (next.length <= 1) setViewMode('single');
    if (next.length === 0) setHasAnalyzed(false);
  };

  // Manual fictício + duas peças geradas no navegador: dá para ver o app inteiro sem enviar nada.
  const handleLoadSample = () => {
    const sample = buildSample();
    const items: BatchAssetItem[] = sample.pieces.map((piece, i) => ({
      id: `sample-${Date.now()}-${i}`,
      name: piece.name,
      sizeKb: piece.sizeKb,
      dataUrl: piece.dataUrl,
      error: null,
      result: null
    }));
    setManualXray(null);
      setStyleGuide(null);
    setManualFile(null);
    setCustomManualName('Aura · manual de exemplo');
    setManualLoaded(true);
    setRulesJsonText(JSON.stringify(sample.rules, null, 2));
    setShowJsonDrawer(false);
    setManualStatus({
      state: 'ok',
      message: 'Exemplo carregado: manual fictício "Aura" (3 cores) e duas peças, uma aderente e outra com desvios.'
    });
    setAssets(items);
    setActiveAssetId(items[0].id);
    setViewMode('batch');
    void runBatchAudit(items, sample.rules);
    window.setTimeout(() => document.getElementById('diagnostico')?.scrollIntoView({ behavior: 'smooth' }), 120);
  };

  const handleReset = () => {
    setManualXray(null);
      setStyleGuide(null);
    setManualFile(null);
    setManualLoaded(false);
    setCustomManualName(null);
    setDsUrlInput('');
    setRulesJsonText(JSON.stringify(EMPTY_BRAND_RULES, null, 2));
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
    const needsAdjustment = evaluated.filter((item) => (item.result?.totalScore ?? 0) < SCORE_PASS).length;
    return {
      count: evaluated.length,
      avgScore: Math.round(sum / evaluated.length),
      needsAdjustment
    };
  }, [assets]);

  const buildReportMarkdown = (): { md: string; multiple: boolean } | null => {
    const targets =
      viewMode === 'batch' && assets.length > 1
        ? assets.filter((a) => a.result)
        : activeAsset?.result
        ? [activeAsset]
        : [];
    if (targets.length === 0) return null;

    const brandLabel = activeRules.brand || customManualName || 'Sistema de Marca carregado';
    const statusText = (score: number) => SCORE_LABEL[scoreStatus(score)];

    const md =
      targets.length === 1 && targets[0].result
        ? (() => {
            const item = targets[0];
            const r = item.result!;
            return [
              `## Brand-o-checker — Relatório de Auditoria`,
              `- **Sistema de Marca:** ${brandLabel}`,
              `- **Peça:** ${item.name} (${r.pixelData.dimensions.width}×${r.pixelData.dimensions.height}px)`,
              `- **Brand Score:** **${r.totalScore}/100** (${statusText(r.totalScore)})`,
              ``,
              `### Paleta Extraída (CIEDE2000)`,
              ...r.pixelData.colors.map(
                (c) =>
                  `- \`${c.extractedHex}\` (${c.percentage}%) → Token mais próximo: \`${c.closestOfficial.hex}\` (${c.closestOfficial.name}) | ΔE \`${c.deltaE}\` | ${c.isCompliant ? 'CONFORME' : 'DESVIO'}`
              ),
              ``,
              `### Checklist Técnico`,
              ...r.checklist.map(
                (chk) =>
                  `- [${chk.status === 'pass' ? 'x' : ' '}] **${chk.title}** (\`${chk.metric}\`)${chk.measured === false ? ' _fora do cálculo_' : ''}${chk.ruleRef ? ` _manual p. ${chk.ruleRef.page}_` : ''}: ${chk.description}`
              ),
              ``,
              `_Gerado via [Brand-o-checker](${GITHUB_REPO_URL})_`
            ].join('\n');
          })()
        : [
            `## Brand-o-checker — Auditoria em Lote (${brandLabel})`,
            `- **Peças auditadas:** ${batchSummary.count}`,
            `- **Aderência média:** **${batchSummary.avgScore}/100**`,
            `- **Peças abaixo de ${SCORE_PASS}:** ${batchSummary.needsAdjustment}`,
            ``,
            `### Consolidação por peça`,
            ...targets.map((item) => {
              const r = item.result!;
              return `- **${item.name}**: **${r.totalScore}/100** (${statusText(r.totalScore)}) · Fora da paleta: \`${r.measurements ? r.measurements.offPercent.toFixed(1) + '%' : 'n/d'}\``;
            }),
            ``,
            `_Gerado via [Brand-o-checker](${GITHUB_REPO_URL})_`
          ].join('\n');

    return { md, multiple: targets.length > 1 };
  };

  const handleDownloadReport = () => {
    const report = buildReportMarkdown();
    if (!report) return;
    const blob = new Blob([report.md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = report.multiple
      ? 'brand-o-checker-lote.md'
      : `brand-o-checker-${(activeAsset?.name ?? 'peca').replace(/\.[^.]+$/, '')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyMarkdownReport = async () => {
    const report = buildReportMarkdown();
    if (!report) return;
    try {
      await navigator.clipboard.writeText(report.md);
      setCopiedReport(true);
      window.setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      // Sem permissão de clipboard (http, iframe): entrega o arquivo em vez de falhar em silêncio.
      handleDownloadReport();
    }
  };

  const getStatusBadge = (status: Status) => {
    if (status === 'pass') {
      return {
        label: 'Aprovada',
        className: 'bg-pass-bg text-pass border border-pass/20',
        icon: <CheckCircle2 size={16} className="text-pass shrink-0 mt-0.5" />
      };
    }
    if (status === 'warn') {
      return {
        label: 'Requer ajustes',
        className: 'bg-warn-bg text-warn border border-warn/20',
        icon: <AlertTriangle size={16} className="text-warn-strong shrink-0 mt-0.5" />
      };
    }
    return {
      label: 'Reprovada',
      className: 'bg-fail-bg text-fail border border-fail/20',
      icon: <XCircle size={16} className="text-fail shrink-0 mt-0.5" />
    };
  };

  const getScoreChipClass = (score: number) => {
    const status = scoreStatus(score);
    if (status === 'pass') return 'bg-pass-bg text-pass border border-pass/15';
    if (status === 'warn') return 'bg-warn-bg text-warn border border-warn/15';
    return 'bg-fail-bg text-fail border border-fail/15';
  };

  const readyToAnalyze = manualLoaded && assets.length > 0 && !jsonError;
  const activeResult = activeAsset?.result || null;
  const overallStatus: Status | null = activeResult ? scoreStatus(activeResult.totalScore) : null;

  const statusHelperText = useMemo(() => {
    if (isAnalyzing) {
      return `Processando ${assets.length} ${assets.length === 1 ? 'peça' : 'peças'}…`;
    }
    if (!manualLoaded && assets.length === 0) {
      return 'Carregue um manual/DS e pelo menos uma peça para iniciar.';
    }
    if (!manualLoaded) {
      return 'Aguardando regras de marca (PDF, JSON ou URL do DS).';
    }
    if (assets.length === 0) {
      return 'Aguardando upload de uma ou mais peças.';
    }
    if (jsonError) {
      return 'Schema JSON inválido. Corrija antes de executar.';
    }
    return `Pronto para auditar ${assets.length} ${assets.length === 1 ? 'peça' : 'peças'}.`;
  }, [isAnalyzing, manualLoaded, assets.length, jsonError]);

  const tokenCount = activeRules.palette?.colors?.length ?? 0;

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col">
      {/* HEADER ARQUITETÔNICO */}
      <header className="sticky top-0 z-30 bg-paper/90 backdrop-blur-md border-b border-line">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-10 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <a
              href="#"
              className="inline-flex items-center gap-2.5 font-medium tracking-[-0.025em] text-[15px] text-ink"
            >
              <span className="w-4 h-4 bg-ink relative inline-block rounded-[3px]">
                <span className="absolute right-[3px] top-[3px] w-1.5 h-1.5 rounded-full bg-paper block" />
              </span>
              <span>Brand-o-checker</span>
            </a>

            <span className="hidden lg:inline-block h-4 w-px bg-line-strong" aria-hidden="true" />

            <nav aria-label="Navegação principal" className="hidden md:flex items-center gap-6 text-[13.5px] text-mute">
              <a href="#enviar" className="hover:text-ink transition-colors">
                Workspace
              </a>
              <a href="#diagnostico" className="hover:text-ink transition-colors">
                Diagnóstico
              </a>
              <a href="#metodologia" className="hover:text-ink transition-colors">
                Metodologia
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowJsonDrawer(!showJsonDrawer)}
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-medium border transition-colors ${
                showJsonDrawer
                  ? 'bg-ink text-paper border-ink'
                  : 'bg-white text-ink border-line-strong hover:border-ink'
              }`}
            >
              <Code2 size={14} />
              <span>Tokens JSON</span>
              {tokenCount > 0 && (
                <span
                  className={`font-mono text-[11px] tabular-nums px-1.5 py-0.5 rounded ${
                    showJsonDrawer ? 'bg-white/15 text-white' : 'bg-sunken text-mute'
                  }`}
                >
                  {tokenCount}
                </span>
              )}
            </button>

            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12.5px] font-medium bg-white text-ink border border-line-strong hover:border-ink transition-colors"
            >
              <GitHubIcon size={14} />
              <span className="hidden sm:inline">GitHub</span>
              <ArrowUpRight size={13} className="text-mute" />
            </a>

            <a
              href="#enviar"
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-md bg-ink text-paper text-[12.5px] font-medium hover:bg-ink-hover transition-colors"
            >
              <span>Auditar peça</span>
              <ArrowRight size={14} />
            </a>
          </div>
        </div>
      </header>

      {/* DRAWER DE SCHEMA JSON */}
      {showJsonDrawer && (
        <div className="border-b border-line bg-sunken">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-10 py-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-3">
                <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-mute">
                  SCHEMA DE REGRAS
                </span>
                <span className="text-[13.5px] font-medium text-ink">
                  Manual / Design System JSON
                </span>
              </div>
              <div className="flex items-center gap-4 text-[12.5px]">
                {jsonError ? (
                  <span className="font-mono text-fail">ERRO: {jsonError}</span>
                ) : (
                  <span className="font-mono text-pass">SCHEMA VÁLIDO</span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setManualLoaded(true);
                    if (!customManualName) setCustomManualName('brand-tokens.json');
                    setShowJsonDrawer(false);
                  }}
                  className="text-ink font-medium underline underline-offset-4 hover:opacity-70"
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
              className="w-full bg-white text-ink border border-line-strong rounded-lg p-4 font-mono text-[12px] focus:outline-none focus:border-ink leading-relaxed"
            />
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* HERO + WORKSPACE DE ENTRADA */}
        <section id="enviar" className="border-b border-line">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-10 py-12 lg:py-20 grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] gap-10 lg:gap-16 items-start">
            <div className="lg:pt-2">
              <div className="flex items-center gap-3 mb-7">
                <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-mute border border-line-strong bg-white px-2.5 py-1 rounded">
                  <span className="w-1.5 h-1.5 rounded-full bg-pass" />
                  Brand Governance Engine
                </span>
                <span className="eyebrow">
                  CIEDE2000 · WCAG 2.1
                </span>
              </div>

              <h1 className="font-normal tracking-[-0.04em] leading-[1.02] text-[clamp(38px,5.1vw,66px)] max-w-[13em] text-ink">
                Auditoria objetiva de aderência para sistemas de marca.
              </h1>

              <p className="mt-6 mb-7 max-w-[36em] text-mute text-[16.5px] leading-[1.55]">
                Converta manuais em PDF, tokens JSON ou URLs públicas de Design Systems em regras verificáveis. Inspecione desvios cromáticos por pixel, distribuição de paleta e contraste de bordas antes da publicação.
              </p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-3 mb-10">
                <button
                  type="button"
                  onClick={handleLoadSample}
                  disabled={isAnalyzing}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-ink text-paper text-[13.5px] font-medium hover:bg-ink-hover transition-colors disabled:opacity-40"
                >
                  <Sparkles size={15} />
                  <span>Ver com um exemplo</span>
                </button>
                <span className="text-[12.5px] text-mute">Manual e peças fictícios, nada precisa ser enviado.</span>
              </div>

              {/* PIPELINE EM 3 PASSOS COM RIGOR EDITORIAL */}
              <div className="border-t border-line pt-6 grid grid-cols-1 sm:grid-cols-3 gap-5 mb-8">
                <div>
                  <div className="font-mono text-[11px] text-faint mb-1.5">01 / SISTEMA</div>
                  <p className="text-[13.5px] text-ink leading-snug">
                    Extraia tokens de um manual PDF, schema JSON ou URL pública de Design System.
                  </p>
                </div>
                <div>
                  <div className="font-mono text-[11px] text-faint mb-1.5">02 / PEÇAS</div>
                  <p className="text-[13.5px] text-ink leading-snug">
                    Suba um criativo isolado ou um lote completo de campanha em PNG, JPG ou WebP.
                  </p>
                </div>
                <div>
                  <div className="font-mono text-[11px] text-faint mb-1.5">03 / TELEMETRIA</div>
                  <p className="text-[13.5px] text-ink leading-snug">
                    Leia o mapa de desvios ΔE2000, contraste WCAG e exporte o parecer técnico em Markdown.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] text-mute font-mono">
                <span>Processamento local em Canvas 2D</span>
                <span className="text-line-strong">·</span>
                <a
                  href={GITHUB_REPO_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-ink hover:underline underline-offset-4"
                >
                  <span>github.com/Will-jr1/brand-o-checker</span>
                  <ArrowUpRight size={13} />
                </a>
              </div>
            </div>

            {/* PAINEL DE INPUT */}
            <div className="bg-white border border-line rounded-xl p-5 sm:p-6 grid gap-4 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-line-soft">
                <div>
                  <div className="eyebrow">
                    INPUT DE AUDITORIA
                  </div>
                  <h2 className="text-[18px] font-medium tracking-[-0.02em] text-ink">
                    Regras &amp; Peças
                  </h2>
                </div>
                {(manualLoaded || assets.length > 0) && (
                  <button
                    type="button"
                    onClick={handleReset}
                    className="font-mono text-[11.5px] text-mute hover:text-ink underline underline-offset-4"
                  >
                    Limpar sessão
                  </button>
                )}
              </div>

              {/* SELETOR DE FONTE */}
              <div
                className="grid grid-cols-2 bg-sunken p-1 rounded-lg border border-line-soft"
                role="tablist"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceType === 'file'}
                  onClick={() => setSourceType('file')}
                  className={`py-1.5 px-3 rounded-md text-[12.5px] font-medium transition-colors ${
                    sourceType === 'file'
                      ? 'bg-ink text-paper'
                      : 'text-mute hover:text-ink'
                  }`}
                >
                  Manual (PDF / JSON)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sourceType === 'url'}
                  onClick={() => setSourceType('url')}
                  className={`py-1.5 px-3 rounded-md text-[12.5px] font-medium transition-colors ${
                    sourceType === 'url'
                      ? 'bg-ink text-paper'
                      : 'text-mute hover:text-ink'
                  }`}
                >
                  URL do Design System
                </button>
              </div>

              {sourceType === 'file' ? (
                <>
                  <UploadDropzone
                    icon={<FileText size={18} />}
                    title="Manual de marca ou Tokens"
                    hint="PDF ou JSON · arquivo único"
                    accept={isManualFile}
                    rejectMessage="Formato não suportado. Envie um arquivo .pdf ou .json."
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

                  <label className="flex items-center gap-2.5 px-1 text-[12.5px] text-mute cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={useAiReading}
                      onChange={(e) => setUseAiReading(e.target.checked)}
                      className="accent-ink rounded"
                    />
                    <span>Usar extração assistida por IA (padrão: leitura determinística local)</span>
                  </label>
                </>
              ) : (
                <div className="bg-paper rounded-lg p-4 grid gap-3 border border-line">
                  <div className="flex items-start gap-2.5 text-[14px] font-medium text-ink">
                    <span className="w-8 h-8 rounded-md bg-white border border-line text-ink grid place-items-center shrink-0">
                      <Globe size={16} />
                    </span>
                    <div>
                      <div>URL pública do Design System</div>
                      <div className="text-[12px] font-normal text-mute">
                        Lê variáveis CSS, tokens JSON, paleta e tipografia de documentações abertas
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
                      className="flex-1 min-w-0 bg-white text-ink placeholder:text-faint px-3 py-2 rounded-md text-[13px] border border-line-strong focus:outline-none focus:border-ink"
                    />
                    <button
                      type="button"
                      onClick={() => void handleReadDesignSystemUrl()}
                      disabled={!dsUrlInput.trim() || manualStatus.state === 'loading'}
                      className="px-4 py-2 rounded-md bg-ink text-paper text-[12.5px] font-medium hover:bg-ink-hover transition-colors disabled:opacity-40 shrink-0"
                    >
                      {manualStatus.state === 'loading' ? 'Lendo…' : 'Extrair'}
                    </button>
                  </div>

                  {manualLoaded && customManualName && (
                    <div className="font-mono text-[11.5px] text-pass truncate">
                      CARREGADO: {customManualName}
                    </div>
                  )}
                </div>
              )}

              {manualStatus.state !== 'idle' && manualStatus.state !== 'loading' && (
                <div
                  className={`px-3.5 py-2.5 rounded-lg text-[12.5px] border ${
                    manualStatus.state === 'error'
                      ? 'bg-fail-bg text-fail border-fail/20'
                      : 'bg-sunken text-ink border-line-strong'
                  }`}
                >
                  {manualStatus.message}
                </div>
              )}

              <UploadDropzone
                icon={<ImageIcon size={18} />}
                title="Peças para auditoria"
                hint="PNG, JPG ou WebP · peça única ou lote"
                accept={isImageFile}
                acceptFiles={filterImageFiles}
                rejectMessage="Formato não suportado. Envie PNG, JPG ou WebP."
                onFile={(f) => void handleAssetsBatch([f])}
                onFiles={(fs) => void handleAssetsBatch(fs)}
                onBrowse={() => assetInputRef.current?.click()}
                loadedItems={assets.map((a) => ({ id: a.id, name: a.name }))}
                onRemoveItem={isAnalyzing ? undefined : handleRemoveAsset}
              />
              <input
                ref={assetInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={handleAssetInputChange}
                className="hidden"
              />

              <div className="pt-2 border-t border-line-soft flex items-center justify-between gap-4 flex-wrap">
                <span className="text-[12.5px] text-mute" role="status">
                  {statusHelperText}
                </span>

                <button
                  type="button"
                  onClick={() => {
                    void runBatchAudit(assets, activeRules);
                    document.getElementById('diagnostico')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  disabled={isAnalyzing || !readyToAnalyze}
                  className="inline-flex items-center gap-2.5 px-5 py-2.5 rounded-md bg-ink text-paper text-[13.5px] font-medium hover:bg-ink-hover transition-colors disabled:opacity-35 disabled:cursor-not-allowed ml-auto"
                >
                  <span>
                    {isAnalyzing
                      ? 'Auditando…'
                      : assets.length > 1
                      ? `Auditar lote (${assets.length})`
                      : 'Executar auditoria'}
                  </span>
                  {isAnalyzing ? (
                    <RefreshCw size={14} className="animate-spin" />
                  ) : (
                    <ArrowRight size={15} />
                  )}
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* RAIO-X DO MANUAL */}
        {styleGuide && <StyleGuidePanel guide={styleGuide.guide} file={styleGuide.file} />}

        {manualXray && (
          <section id="raio-x" className="border-b border-line py-16 bg-white/50">
            <div className="max-w-[1280px] mx-auto px-5 sm:px-10">
              <div className="eyebrow mb-3">
                INSPEÇÃO DE TOKENS
              </div>
              <ManualXrayPanel
                xray={manualXray}
                file={manualFile}
                rules={activeRules}
                onRulesChange={(next) => setRulesJsonText(JSON.stringify(next, null, 2))}
              />
            </div>
          </section>
        )}

        {/* DIAGNÓSTICO */}
        <section id="diagnostico" className="border-b border-line py-16 lg:py-20">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-10">
            <div className="flex justify-between items-end gap-5 flex-wrap mb-8 pb-5 border-b border-line">
              <div>
                <div className="eyebrow mb-2">
                  RELATÓRIO DE CONFORMIDADE
                </div>
                <h2 className="font-normal tracking-[-0.035em] leading-[1.05] text-[clamp(28px,3.4vw,42px)] text-ink">
                  Diagnóstico
                </h2>
              </div>

              {hasAnalyzed && (
                <div className="flex items-center gap-2.5 flex-wrap">
                  {assets.length > 1 && (
                    <div
                      className="inline-flex bg-sunken rounded-md p-0.5 border border-line-strong"
                      role="group"
                      aria-label="Modo de exibição"
                    >
                      <button
                        type="button"
                        onClick={() => setViewMode('single')}
                        className={`px-3 py-1.5 rounded text-[12.5px] font-medium transition-colors ${
                          viewMode === 'single'
                            ? 'bg-ink text-paper'
                            : 'text-mute hover:text-ink'
                        }`}
                      >
                        Individual
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode('batch')}
                        className={`px-3 py-1.5 rounded text-[12.5px] font-medium transition-colors tabular-nums ${
                          viewMode === 'batch'
                            ? 'bg-ink text-paper'
                            : 'text-mute hover:text-ink'
                        }`}
                      >
                        Lote ({assets.length})
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowBoundingBoxes(!showBoundingBoxes)}
                    className="px-3.5 py-2 rounded-md bg-white border border-line-strong text-ink text-[12.5px] font-medium hover:border-ink transition-colors"
                  >
                    {showBoundingBoxes ? 'Ocultar pins' : 'Mostrar pins'}
                  </button>

                  {activeResult && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleCopyMarkdownReport()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-white border border-line-strong text-ink text-[12.5px] font-medium hover:border-ink transition-colors"
                      >
                        {copiedReport ? (
                          <>
                            <Check size={14} className="text-pass" />
                            <span>Copiado</span>
                          </>
                        ) : (
                          <>
                            <Copy size={14} />
                            <span>Copiar parecer</span>
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleDownloadReport}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-ink text-paper text-[12.5px] font-medium hover:bg-ink-hover transition-colors"
                      >
                        <Download size={14} />
                        <span>Baixar .md</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleReset}
                    className="px-2 py-2 text-[12.5px] text-mute hover:text-ink underline underline-offset-4"
                  >
                    Nova auditoria
                  </button>
                </div>
              )}
            </div>

            {!hasAnalyzed ? (
              <div className="bg-white border border-line rounded-xl p-10 sm:p-16 text-center">
                <div className="w-11 h-11 rounded-lg bg-sunken border border-line text-ink grid place-items-center mx-auto mb-5">
                  <Upload size={19} />
                </div>
                <h3 className="text-[19px] font-medium tracking-[-0.02em] text-ink">
                  Aguardando execução da auditoria
                </h3>
                <p className="text-[14.5px] text-mute max-w-[36em] mx-auto mt-2 mb-7">
                  Carregue o manual de marca ou URL do Design System, adicione uma ou mais peças e execute a auditoria para inspecionar desvios ΔE2000, contraste WCAG nas bordas e pins cromáticos.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <a
                    href="#enviar"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-ink text-paper text-[13px] font-medium hover:bg-ink-hover transition-colors"
                  >
                    <span>Configurar entrada</span>
                    <ArrowRight size={14} />
                  </a>
                  <button
                    type="button"
                    onClick={handleLoadSample}
                    disabled={isAnalyzing}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-white border border-line-strong hover:border-ink text-ink text-[13px] font-medium transition-colors disabled:opacity-40"
                  >
                    <Sparkles size={14} />
                    <span>Ver com um exemplo</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {viewMode === 'batch' && assets.length > 1 && (
                  <div className="grid grid-cols-1 md:grid-cols-3 bg-white border border-line rounded-xl overflow-hidden mb-5 divide-y md:divide-y-0 md:divide-x divide-line">
                    <div className="p-6 flex flex-col justify-between min-h-[124px]">
                      <span className="eyebrow">
                        VOLUME AUDITADO
                      </span>
                      <div className="mt-4 flex items-baseline gap-2">
                        <b className="font-normal tracking-[-0.04em] leading-none text-[42px] tabular-nums text-ink">
                          {batchSummary.count}
                        </b>
                        <span className="text-[13.5px] text-mute">peças</span>
                      </div>
                    </div>

                    <div className="p-6 bg-ink text-paper flex flex-col justify-between min-h-[124px]">
                      <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-white/60">
                        ADERÊNCIA MÉDIA {activeRules.brand ? `· ${activeRules.brand.toUpperCase()}` : ''}
                      </span>
                      <div className="mt-4 flex items-baseline gap-1.5">
                        <b className="font-normal tracking-[-0.04em] leading-none text-[42px] tabular-nums">
                          {batchSummary.avgScore}
                        </b>
                        <span className="font-mono text-[14px] text-white/60">/100</span>
                      </div>
                    </div>

                    <div className="p-6 flex flex-col justify-between min-h-[124px]">
                      <span className="eyebrow">
                        REQUEREM REVISÃO (&lt; {SCORE_PASS})
                      </span>
                      <div className="mt-4 flex items-baseline gap-2">
                        <b className="font-normal tracking-[-0.04em] leading-none text-[42px] tabular-nums text-ink">
                          {batchSummary.needsAdjustment}
                        </b>
                        <span className="text-[13.5px] text-mute">
                          {batchSummary.needsAdjustment === 1 ? 'peça' : 'peças'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                <div
                  className={`grid gap-5 items-start ${
                    viewMode === 'batch' && assets.length > 1
                      ? 'grid-cols-1 lg:grid-cols-[290px_1fr]'
                      : 'grid-cols-1'
                  }`}
                >
                  {viewMode === 'batch' && assets.length > 1 && (
                    <div className="bg-white border border-line rounded-xl p-2 grid gap-1">
                      <div className="px-2.5 py-1.5 eyebrow">
                        Fila do lote
                      </div>
                      {assets.map((item) => {
                        const isSelected = item.id === activeAsset?.id;
                        const score = item.result?.totalScore ?? null;
                        const c1 = item.result?.pixelData.colors[0]?.extractedHex || '#171717';
                        const c2 = item.result?.pixelData.colors[1]?.extractedHex || '#D4D4CC';
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setActiveAssetId(item.id);
                              setActiveAnnotationId(null);
                            }}
                            className={`w-full flex items-center gap-3 p-2 rounded-lg text-left text-[13.5px] transition-colors ${
                              isSelected
                                ? 'bg-sunken ring-1 ring-ink'
                                : 'hover:bg-paper'
                            }`}
                          >
                            <span
                              className="w-9 h-9 rounded-md shrink-0 block border border-black/10"
                              style={{ background: `linear-gradient(135deg, ${c1}, ${c2})` }}
                            />
                            <span className="truncate font-medium text-ink">{item.name}</span>
                            {score !== null && (
                              <span
                                className={`ml-auto font-mono text-[11.5px] font-medium tabular-nums px-2 py-0.5 rounded shrink-0 ${getScoreChipClass(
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

                  <div className="bg-white border border-line rounded-xl p-5 sm:p-7 grid grid-cols-1 lg:grid-cols-[1.08fr_0.92fr] gap-7 items-start">
                    <div>
                      {!activeAsset?.dataUrl || activeAsset?.error ? (
                        <div className="rounded-lg bg-paper border border-line p-8 text-center">
                          <p className="text-[14.5px] font-medium">
                            {activeAsset?.error || 'Não foi possível exibir a imagem.'}
                          </p>
                        </div>
                      ) : (
                        <>
                        <DeviationViewer
                          src={activeAsset.dataUrl}
                          alt={activeAsset.name}
                          palette={activeRules.palette?.colors ?? []}
                          toleranceDeltaE={
                            activeRules.palette?.toleranceDeltaE ?? DEFAULT_TOLERANCE_DE
                          }
                        >
                          {showBoundingBoxes &&
                            activeResult?.annotations?.map((ann) => {
                              const active = activeAnnotationId === ann.id;
                              const pinStyle =
                                ann.type === 'fail'
                                  ? 'bg-fail text-white border-white/40'
                                  : ann.type === 'warn'
                                  ? 'bg-warn-strong text-white border-white/40'
                                  : 'bg-ink text-white border-white/40';

                              return (
                                <button
                                  key={ann.id}
                                  type="button"
                                  onClick={() => setActiveAnnotationId(active ? null : ann.id)}
                                  style={{
                                    top: ann.box.top,
                                    left: ann.box.left
                                  }}
                                  className={`-translate-x-1/2 -translate-y-1/2 absolute inline-flex items-center gap-1 px-2 py-0.5 rounded border font-mono text-[10.5px] font-medium whitespace-nowrap shadow-sm transition-transform ${pinStyle} ${
                                    active
                                      ? 'scale-110 ring-2 ring-ink ring-offset-1 z-20'
                                      : 'z-10 hover:scale-105'
                                  }`}
                                >
                                  <MapPin size={10} />
                                  <span>{ann.label}</span>
                                </button>
                              );
                            })}
                        </DeviationViewer>
                        <PieceReview
                          key={activeAsset.id}
                          src={activeAsset.dataUrl}
                          rules={activeRules}
                          guide={styleGuide?.guide}
                        />
                        </>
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
                                className={`text-left p-3 rounded-lg border transition-colors ${
                                  active
                                    ? 'bg-ink text-paper border-ink'
                                    : 'bg-paper text-ink border-line-soft hover:border-ink/40'
                                }`}
                              >
                                <div className="font-mono text-[12px] font-medium">{ann.label}</div>
                                <div
                                  className={`text-[12px] mt-1 leading-snug ${
                                    active ? 'text-white/75' : 'text-mute'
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

                    <div>
                      <div className="flex items-start justify-between gap-3 pb-4 border-b border-line-soft">
                        <div className="min-w-0">
                          <div className="eyebrow mb-1">
                            PEÇA AUDITADA
                            {activeResult
                              ? ` · ${activeResult.pixelData.dimensions.width}×${activeResult.pixelData.dimensions.height}PX`
                              : ''}
                          </div>
                          <h3 className="text-[19px] font-medium tracking-[-0.02em] truncate text-ink">
                            {activeAsset?.name}
                          </h3>
                        </div>

                        {activeResult && overallStatus && (
                          <div className="text-right shrink-0">
                            <div className="font-normal tracking-[-0.04em] leading-none text-[32px] tabular-nums text-ink">
                              {activeResult.totalScore}
                              <span className="font-mono text-[12px] text-faint">/100</span>
                            </div>
                            <span
                              className={`mt-1.5 inline-block font-mono text-[10.5px] uppercase tracking-[0.06em] px-2 py-0.5 rounded ${
                                getStatusBadge(overallStatus).className
                              }`}
                            >
                              {getStatusBadge(overallStatus).label}
                            </span>
                          </div>
                        )}
                      </div>

                      {activeResult?.measurements && (
                        <p className="font-mono text-[11.5px] text-mute mt-3 leading-relaxed">
                          PESOS APLICADOS:{' '}
                          {[
                            activeResult.measurements.weights.adherence > 0 &&
                              `PALETA ${activeResult.measurements.weights.adherence}%`,
                            activeResult.measurements.weights.proportion > 0 &&
                              `PROPORÇÃO ${activeResult.measurements.weights.proportion}%`,
                            activeResult.measurements.weights.contrast > 0 &&
                              `CONTRASTE ${activeResult.measurements.weights.contrast}%`
                          ]
                            .filter(Boolean)
                            .join(' · ')}{' '}
                          (itens qualitativos não entram no score)
                        </p>
                      )}

                      {activeResult && (
                        <>
                          <ul className="list-none p-0 divide-y divide-line-soft my-5 border-y border-line-soft">
                            {activeResult.checklist.map((item) => {
                              const badge = getStatusBadge(item.status);
                              const notMeasured = item.measured === false;
                              return (
                                <li
                                  key={item.id}
                                  className={`grid grid-cols-[20px_1fr] gap-3 py-3.5 text-[14px] ${
                                    notMeasured ? 'opacity-65' : ''
                                  }`}
                                >
                                  {notMeasured ? (
                                    <Info size={16} className="text-faint shrink-0 mt-0.5" />
                                  ) : (
                                    badge.icon
                                  )}
                                  <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <b className="font-medium text-ink">{item.title}</b>
                                      <span className="font-mono text-[11.5px] text-mute">
                                        {item.metric}
                                      </span>
                                      {notMeasured && (
                                        <span className="font-mono text-[10px] uppercase tracking-[0.06em] px-1.5 py-0.5 rounded bg-sunken text-mute">
                                          Fora da nota
                                        </span>
                                      )}
                                      {item.ruleRef && (
                                        <span
                                          title={item.ruleRef.text}
                                          className="font-mono text-[10px] uppercase tracking-[0.06em] px-1.5 py-0.5 rounded bg-ink text-paper"
                                        >
                                          Manual p. {item.ruleRef.page}
                                        </span>
                                      )}
                                    </div>
                                    <span className="block text-mute text-[13px] mt-1 leading-relaxed">
                                      {item.description}
                                    </span>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>

                          {activeResult.measurements && (
                            <MeasurementPanel m={activeResult.measurements} />
                          )}

                          <div className="mt-5">
                            <div className="eyebrow mb-2">
                              SWATCHES EXTRAÍDOS
                            </div>
                            <div className="flex gap-1.5 flex-wrap" aria-label="Cores extraídas da peça">
                              {activeResult.pixelData.colors.map((c, idx) => (
                                <div
                                  key={idx}
                                  className="inline-flex items-center gap-2 font-mono text-[11.5px] bg-paper border border-line rounded-md py-1 pl-1.5 pr-2.5 tabular-nums"
                                >
                                  <span
                                    className="w-3.5 h-3.5 rounded-[3px] border border-black/15 inline-block"
                                    style={{ backgroundColor: c.extractedHex }}
                                  />
                                  <span className="text-ink">{c.extractedHex}</span>
                                  <span className="text-faint">ΔE {c.deltaE}</span>
                                </div>
                              ))}
                            </div>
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

        {/* METODOLOGIA & ESCOPO TÉCNICO */}
        <section id="metodologia" className="py-16 lg:py-20">
          <div className="max-w-[1280px] mx-auto px-5 sm:px-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-10">
              <div>
                <div className="eyebrow mb-2">
                  ESPECIFICAÇÃO TÉCNICA
                </div>
                <h2 className="font-normal tracking-[-0.035em] leading-[1.06] text-[clamp(26px,3vw,38px)] text-ink">
                  Metodologia transparente, limites explícitos.
                </h2>
              </div>

              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-white border border-line-strong hover:border-ink text-[13px] font-medium text-ink transition-colors w-fit"
              >
                <GitHubIcon size={15} />
                <span>Inspecionar código no GitHub</span>
                <ArrowUpRight size={14} className="text-mute" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 bg-white border border-line rounded-xl divide-y md:divide-y-0 md:divide-x divide-line">
              <div className="p-6 sm:p-8">
                <div className="eyebrow mb-3">
                  01 · MEDIDO NO PIXEL
                </div>
                <h3 className="text-[16.5px] font-medium text-ink mb-2">
                  Cromatografia perceptual
                </h3>
                <p className="text-[13.5px] text-mute leading-relaxed">
                  Calcula aderência de paleta em espaço CIE Lab via <strong className="font-medium text-ink">CIEDE2000 (ΔE)</strong>, proporção de uso por token e contraste WCAG nas transições de borda.
                </p>
              </div>

              <div className="p-6 sm:p-8">
                <div className="eyebrow mb-3">
                  02 · GOVERNANÇA EDITÁVEL
                </div>
                <h3 className="text-[16.5px] font-medium text-ink mb-2">
                  Schema JSON auditável
                </h3>
                <p className="text-[13.5px] text-mute leading-relaxed">
                  Toda regra extraída de PDF ou URL de Design System fica exposta em JSON aberto e rastreável por página, permitindo calibrar tolerâncias antes da validação em lote.
                </p>
              </div>

              <div className="p-6 sm:p-8">
                <div className="eyebrow mb-3">
                  03 · GUARDRAILS DE SCORE
                </div>
                <h3 className="text-[16.5px] font-medium text-ink mb-2">
                  Sem inferência opaca
                </h3>
                <p className="text-[13.5px] text-mute leading-relaxed">
                  Tipografia em raster, área de respiro da marca e direção de arte são exibidos como lembrete de revisão humana e nunca contaminam a pontuação numérica.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* RODAPÉ EDITORIAL */}
      <footer className="bg-ink text-paper pt-10 overflow-hidden">
        <div className="max-w-[1280px] mx-auto px-5 sm:px-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-8 border-b border-white/15 text-[13px] text-white/70">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-white font-medium">© 2026 Brand-o-checker</span>
              <span className="text-white/30">/</span>
              <span>Projetado por Will jr.</span>
            </div>

            <div className="flex items-center gap-5 flex-wrap font-mono text-[12px]">
              <span className="text-white/50">CIEDE2000 · WCAG 2.1 · CANVAS 2D</span>
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-white hover:text-white/80 transition-colors"
              >
                <GitHubIcon size={14} />
                <span>Will-jr1/brand-o-checker</span>
                <ArrowUpRight size={13} />
              </a>
            </div>
          </div>

          <div
            aria-hidden="true"
            className="font-normal tracking-[-0.055em] leading-[0.88] whitespace-nowrap pt-8 -mb-[0.06em] text-[clamp(44px,11.2vw,164px)] text-white/[0.94] select-none"
          >
            Brand-o-checker
          </div>
        </div>
      </footer>
    </div>
  );
}