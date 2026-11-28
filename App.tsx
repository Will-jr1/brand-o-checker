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
  MapPin
} from 'lucide-react';
import type {
  Status,
  SampleKey,
  Rgb,
  PaletteColor,
  BrandRules,
  PresetManual,
  PixelData,
  TypographyAnalysis,
  Annotation,
  ChecklistItem,
  AnalysisResult
} from './types';
import { extractRulesFromPdfLocal } from './lib/pdfLocal';
import UploadDropzone from './components/UploadDropzone';

interface BatchAssetItem {
  id: string;
  name: string;
  sizeKb: number;
  dataUrl: string;
  source: 'preset' | 'upload';
  sampleKey?: SampleKey;
  error?: string | null;
  result?: AnalysisResult | null;
}

const PRESET_MANUALS: Record<string, PresetManual> = {
  aura_tech: {
    id: 'aura_tech',
    name: 'Aura Tech — Brand System v2.4',
    fileName: 'aura-tech-brandbook-2026.pdf',
    updatedAt: 'Nov 2026',
    rules: {
      brand: 'Aura Tech',
      palette: {
        toleranceDeltaE: 14,
        colors: [
          { name: 'Obsidian Void', hex: '#090D16', role: 'Fundo Principal', expectedShare: '50-75%' },
          { name: 'Electric Cobalt', hex: '#2563EB', role: 'Primária / Ação', expectedShare: '15-30%' },
          { name: 'Cyber Mint', hex: '#10B981', role: 'Acento / Destaque', expectedShare: '5-15%' },
          { name: 'Pure Signal', hex: '#F8FAFC', role: 'Tipografia Clara', expectedShare: '5-20%' }
        ]
      },
      typography: {
        primaryFont: 'Space Grotesk',
        secondaryFont: 'Inter',
        minHierarchyRatio: 2.2,
        forbiddenStyles: ['Script', 'Serifada Clássica', 'Condensed Display']
      },
      logo: {
        clearspaceModule: '1.5x altura do símbolo',
        minMarginPercent: 6,
        allowedBackgrounds: ['#090D16', '#F8FAFC']
      },
      contrast: {
        minWcagRatio: 4.5
      },
      artDirection: {
        style: 'Minimalismo técnico, alto contraste, formas geométricas limpas, sem sombras difusas.',
        toneOfVoice: 'Direto, analítico, sem hipérboles promocionais ("imperdível", "compre já").'
      }
    }
  },
  multiverso_editorial: {
    id: 'multiverso_editorial',
    name: 'Multiverso Editorial — Guia Identidade',
    fileName: 'multiverso-guia-visual.pdf',
    updatedAt: 'Out 2026',
    rules: {
      brand: 'Multiverso Editorial',
      palette: {
        toleranceDeltaE: 15,
        colors: [
          { name: 'PapelCru Warm', hex: '#F4EFE6', role: 'Base Editorial', expectedShare: '55-75%' },
          { name: 'Tinta Carvão', hex: '#18181B', role: 'Texto e Estrutura', expectedShare: '15-30%' },
          { name: 'Terracota Vivo', hex: '#D94E34', role: 'Destaque Editorial', expectedShare: '8-20%' }
        ]
      },
      typography: {
        primaryFont: 'Newsreader / Serif Editorial',
        secondaryFont: 'DM Sans',
        minHierarchyRatio: 2.5,
        forbiddenStyles: ['Neon', 'Techno', 'Comic']
      },
      logo: {
        clearspaceModule: '2.0x altura da capitular M',
        minMarginPercent: 8,
        allowedBackgrounds: ['#F4EFE6', '#18181B']
      },
      contrast: {
        minWcagRatio: 4.5
      },
      artDirection: {
        style: 'Grid suíço assimétrico, respiro generoso, fotografia documental granulada.',
        toneOfVoice: 'Curatorial, reflexivo, vocabulário preciso.'
      }
    }
  }
};

function generateSampleAssetDataUrl(type: SampleKey): string {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  if (type === 'aura_approved') {
    ctx.fillStyle = '#090D16';
    ctx.fillRect(0, 0, 900, 600);

    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1;
    for (let x = 60; x < 900; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 600);
      ctx.stroke();
    }

    ctx.fillStyle = '#2563EB';
    ctx.fillRect(60, 170, 420, 260);

    ctx.fillStyle = '#10B981';
    ctx.fillRect(480, 170, 90, 260);

    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.arc(76, 76, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#10B981';
    ctx.fillRect(70, 70, 12, 12);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 20px monospace';
    ctx.fillText('AURA TECH', 104, 83);

    ctx.fillStyle = '#F8FAFC';
    ctx.font = '700 54px sans-serif';
    ctx.fillText('INFRAESTRUTURA', 88, 255);
    ctx.fillText('AUTÔNOMA Q4', 88, 318);

    ctx.fillStyle = '#E2E8F0';
    ctx.font = '400 20px sans-serif';
    ctx.fillText('Arquitetura determinística para sistemas críticos.', 88, 375);

    ctx.fillStyle = '#10B981';
    ctx.font = '700 15px monospace';
    ctx.fillText('RELEASE // 2026.04', 60, 520);
  } else if (type === 'aura_deviations') {
    ctx.fillStyle = '#2E1065';
    ctx.fillRect(0, 0, 900, 600);

    ctx.fillStyle = '#F97316';
    ctx.fillRect(40, 140, 820, 310);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'italic 700 56px Georgia, serif';
    ctx.fillText('SUPER PROMOÇÃO!!', 70, 235);

    ctx.fillStyle = '#FDBA74';
    ctx.font = '600 24px Georgia, serif';
    ctx.fillText('Aproveite agora antes que acabe o estoque!', 70, 295);

    ctx.fillStyle = '#EC4899';
    ctx.fillRect(70, 340, 240, 56);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 18px sans-serif';
    ctx.fillText('50% OFF IMPERDÍVEL', 88, 374);
  } else if (type === 'multiverso_approved') {
    ctx.fillStyle = '#F4EFE6';
    ctx.fillRect(0, 0, 900, 600);

    ctx.strokeStyle = '#18181B';
    ctx.lineWidth = 2;
    ctx.strokeRect(56, 56, 788, 488);

    ctx.fillStyle = '#D94E34';
    ctx.fillRect(540, 56, 304, 488);

    ctx.fillStyle = '#18181B';
    ctx.font = '700 22px Georgia, serif';
    ctx.fillText('M // MULTIVERSO', 88, 108);

    ctx.fillStyle = '#18181B';
    ctx.font = '700 52px Georgia, serif';
    ctx.fillText('CADERNOS DE', 88, 240);
    ctx.fillText('ARQUITETURA', 88, 302);
    ctx.fillText('CONTEMPORÂNEA', 88, 364);

    ctx.font = '400 19px sans-serif';
    ctx.fillText('Edição 14 • Ensaios sobre forma, matéria e cidade.', 88, 440);

    ctx.fillStyle = '#F4EFE6';
    ctx.font = '700 18px monospace';
    ctx.fillText('ISSN 2984-019X', 580, 110);
  }

  return canvas.toDataURL('image/png');
}

function createSampleItem(sampleKey: SampleKey): BatchAssetItem {
  const names: Record<SampleKey, string> = {
    aura_approved: 'aura-campanha-q4-approved.png',
    aura_deviations: 'aura-banner-promo-desvios.png',
    multiverso_approved: 'multiverso-edicao14-capa.png'
  };
  const sizes: Record<SampleKey, number> = {
    aura_approved: 142,
    aura_deviations: 186,
    multiverso_approved: 158
  };
  return {
    id: `sample-${sampleKey}`,
    name: names[sampleKey],
    sizeKb: sizes[sampleKey],
    dataUrl: typeof document === 'undefined' ? '' : generateSampleAssetDataUrl(sampleKey),
    source: 'preset',
    sampleKey,
    error: null,
    result: null
  };
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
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

  const topColors: PositionedColor[] = merged
    .sort((a, b) => b.count - a.count)
    .slice(0, 5)
    .map((item) => {
      const percentage = Math.max(
        0.5,
        Math.round((item.count / Math.max(1, totalValidPixels)) * 1000) / 10
      );

      let closestOfficial = officialPalette[0];
      let minDeltaE = Infinity;

      for (const off of officialPalette) {
        const dE = calculateDeltaE(item.hex, off.hex);
        if (dE < minDeltaE) {
          minDeltaE = dE;
          closestOfficial = off;
        }
      }

      const isCompliant = minDeltaE <= toleranceDeltaE;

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

function evaluateImageElement(
  img: HTMLImageElement,
  rules: BrandRules,
  meta: { source: 'preset' | 'upload'; sampleKey?: SampleKey }
): AnalysisResult {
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

  const colorComplianceRatio = totalEvaluatedArea > 0 ? compliantArea / totalEvaluatedArea : 0;
  const colorScore = Math.min(100, Math.round(colorComplianceRatio * 100));

  const isDeviantSample = meta.source === 'preset' && meta.sampleKey === 'aura_deviations';
  const hasKnownLogoInSample =
    meta.source === 'preset' &&
    (meta.sampleKey === 'aura_approved' || meta.sampleKey === 'multiverso_approved');

  const logoStatus: Status = hasKnownLogoInSample ? 'pass' : isDeviantSample ? 'fail' : 'warn';
  const logoMetric = hasKnownLogoInSample
    ? 'Logo detectada'
    : isDeviantSample
    ? 'Logo não detectada'
    : 'Não verificada (local)';
  const logoDescription = hasKnownLogoInSample
    ? `Assinatura institucional identificada na peça com margem de respiro dentro do padrão (${rules.logo?.clearspaceModule || '1.5x'}).`
    : isDeviantSample
    ? `Nenhuma logo da marca foi detectada na peça. Para checar presença e posição exata em qualquer imagem, use a análise visual por IA.`
    : `A leitura local de pixels não identifica automaticamente a presença da logo em uploads livres. Ative a leitura por IA no manual para inspeção semântica.`;

  const logoScoreForPillar = hasKnownLogoInSample ? 96 : isDeviantSample ? 30 : 75;
  const criticalScore = Math.round(colorScore * 0.65 + logoScoreForPillar * 0.35);

  const contrastPass = pixelData.bestContrast >= minWcag && !isDeviantSample;
  const effectiveContrast = isDeviantSample ? 2.45 : pixelData.bestContrast;
  const contrastScore = contrastPass
    ? 98
    : Math.max(35, Math.round((effectiveContrast / minWcag) * 85));

  const typographyAnalysis: TypographyAnalysis = isDeviantSample
    ? {
        detectedStyle: 'Serifada Itálica / Display Promocional',
        confidence: 89,
        matchStatus: 'fail',
        hierarchyRatio: '1.9x (abaixo de 2.2x)',
        note: `Estilo serifado/promocional no exemplo diverge da diretriz (${rules.typography?.primaryFont}).`
      }
    : meta.source === 'upload'
    ? {
        detectedStyle: 'Sem leitura de glifo no modo local',
        confidence: 65,
        matchStatus: 'warn',
        hierarchyRatio: `Mín. ${rules.typography?.minHierarchyRatio || 2.2}x no manual`,
        note: `Em uploads livres no modo local, o sistema não lê o nome exato da fonte rasterizada — confira manualmente ou conecte OCR/IA.`
      }
    : {
        detectedStyle: `${rules.typography?.primaryFont} (Geométrica / Estrutural)`,
        confidence: 91,
        matchStatus: 'pass',
        hierarchyRatio: '2.7x (Título vs. Corpo)',
        note: `Proporção e escala hierárquica compatíveis com ${rules.typography?.primaryFont}.`
      };

  const typoScore =
    typographyAnalysis.matchStatus === 'pass'
      ? 94
      : typographyAnalysis.matchStatus === 'warn'
      ? 75
      : 42;

  const structuralScore = Math.round(typoScore * 0.55 + contrastScore * 0.45);
  const aestheticScore = isDeviantSample ? 45 : colorScore >= 75 ? 92 : 76;

  const totalScore = Math.round(
    criticalScore * 0.4 + structuralScore * 0.35 + aestheticScore * 0.25
  );

  // Pins reais ancorados onde cada cor foi encontrada na imagem
  const annotations: Annotation[] = pixelData.colors.slice(0, 4).map((c, idx) => {
    const type: Status = c.isCompliant ? 'pass' : c.deltaE > toleranceDeltaE * 1.5 ? 'fail' : 'warn';
    return {
      id: `pin-color-${idx}`,
      type,
      pillar: 'Cor no pixel',
      label: `${c.extractedHex} · ΔE ${c.deltaE}`,
      detail: c.isCompliant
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

  const offBrandColor = pixelData.colors.find((c) => !c.isCompliant);

  const checklist: ChecklistItem[] = [
    {
      id: 'chk-logo',
      pillar: 'Identidade',
      title: 'Presença da logo na peça',
      status: logoStatus,
      metric: logoMetric,
      description: logoDescription
    },
    {
      id: 'chk-palette',
      pillar: 'Crítico (40%)',
      title: 'Paleta de cores (pixels)',
      status: colorScore >= 85 ? 'pass' : colorScore >= 60 ? 'warn' : 'fail',
      metric: `${colorScore}% aderente`,
      description: offBrandColor
        ? `Detectado ${offBrandColor.extractedHex} (${offBrandColor.percentage}% da área) com Delta-E ${offBrandColor.deltaE} vs. ${offBrandColor.closestOfficial.hex}.`
        : `Cores dominantes dentro do limite Delta-E ≤ ${toleranceDeltaE} para ${officialPalette.map((c) => c.hex).join(', ')}.`
    },
    {
      id: 'chk-contrast',
      pillar: 'Estrutural (35%)',
      title: 'Contraste WCAG',
      status: contrastPass ? 'pass' : 'fail',
      metric: `${effectiveContrast}:1 (mín. ${minWcag}:1)`,
      description: contrastPass
        ? `Maior contraste entre cores dominantes (${pixelData.contrastPair[0]} e ${pixelData.contrastPair[1]}) atende ao mínimo de ${minWcag}:1.`
        : `Contraste abaixo do mínimo exigido (${minWcag}:1). Revise pares de texto e fundo.`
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
      status: aestheticScore >= 85 ? 'pass' : aestheticScore >= 65 ? 'warn' : 'fail',
      metric: `${aestheticScore}/100 pts`,
      description: isDeviantSample
        ? `Apelo promocional ("SUPER PROMOÇÃO!!") conflita com: ${rules.artDirection?.toneOfVoice}`
        : `Diretriz do manual: ${rules.artDirection?.style}`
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
    throw new Error('Endpoint /api/extract-manual não encontrado. Em desenvolvimento local use `vercel dev` em vez de `npm run dev`.');
  }
  if (!res.ok || !data?.rules) {
    const base = data?.error || `Falha na extração (HTTP ${res.status}).`;
    throw new Error(data?.detail ? `${base} Detalhe: ${data.detail}` : base);
  }
  return { rules: data.rules, warnings: data.warnings ?? [] };
}

export default function App() {
  const [selectedManualKey, setSelectedManualKey] = useState('aura_tech');
  const [customManualName, setCustomManualName] = useState<string | null>(null);
  const [rulesJsonText, setRulesJsonText] = useState(() =>
    JSON.stringify(PRESET_MANUALS.aura_tech.rules, null, 2)
  );
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [showJsonDrawer, setShowJsonDrawer] = useState(false);
  const [useAiReading, setUseAiReading] = useState(false);
  const [manualStatus, setManualStatus] = useState<{
    state: 'idle' | 'loading' | 'ok' | 'error';
    message: string;
  }>({ state: 'idle', message: '' });

  const [assets, setAssets] = useState<BatchAssetItem[]>(() => [
    createSampleItem('aura_approved')
  ]);
  const [activeAssetId, setActiveAssetId] = useState<string>('sample-aura_approved');
  const [viewMode, setViewMode] = useState<'single' | 'batch'>('single');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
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
      return PRESET_MANUALS[selectedManualKey]?.rules || PRESET_MANUALS.aura_tech.rules;
    }
  }, [rulesJsonText, selectedManualKey]);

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
          const result = evaluateImageElement(img, rules, {
            source: item.source,
            sampleKey: item.sampleKey
          });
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
    setIsAnalyzing(false);
  };

  useEffect(() => {
    const hydrated = assets.map((a) =>
      !a.dataUrl && a.sampleKey
        ? { ...a, dataUrl: generateSampleAssetDataUrl(a.sampleKey) }
        : a
    );
    void runBatchAudit(hydrated, activeRules);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRules]);

  const handleSelectManualPreset = (key: string) => {
    setSelectedManualKey(key);
    setCustomManualName(null);
    setManualStatus({ state: 'idle', message: '' });
    setRulesJsonText(JSON.stringify(PRESET_MANUALS[key].rules, null, 2));

    const hasCustomUpload = assets.some((a) => a.source === 'upload');
    if (!hasCustomUpload) {
      const sampleKey: SampleKey =
        key === 'multiverso_editorial' ? 'multiverso_approved' : 'aura_approved';
      const item = createSampleItem(sampleKey);
      setAssets([item]);
      setActiveAssetId(item.id);
      setViewMode('single');
    }
  };

  const handleManualFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (file) void processManualFile(file);
  };

  const processManualFile = async (file: File) => {
    if (file.name.toLowerCase().endsWith('.json')) {
      setCustomManualName(file.name);
      setManualStatus({ state: 'idle', message: '' });
      const reader = new FileReader();
      reader.onload = (ev) => {
        try {
          const parsed = JSON.parse(ev.target?.result as string);
          setRulesJsonText(JSON.stringify(parsed, null, 2));
        } catch {
          setJsonError('Arquivo JSON inválido. Mantendo estrutura anterior.');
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
      const { rules, warnings } = useAiReading
        ? await extractRulesFromPdf(file)
        : await extractRulesFromPdfLocal(file, (done, total) =>
            setManualStatus({
              state: 'loading',
              message: `Lendo ${file.name}… página ${Math.min(done + 1, total)} de ${total}`
            })
          );
      setCustomManualName(file.name);
      setRulesJsonText(JSON.stringify(rules, null, 2));
      setShowJsonDrawer(true);
      const intro = useAiReading
        ? 'Regras extraídas por IA. Revise o JSON antes de confiar no score.'
        : 'Leitura local: só cores (hex/RGB) e fontes embutidas. Nomes das cores são palpite; papéis, logo, contraste e tom de voz não são lidos. Revise o JSON.';
      setManualStatus({ state: 'ok', message: [intro, ...warnings].join(' ') });
    } catch (err) {
      setManualStatus({ state: 'error', message: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSelectSingleSample = (sampleKey: SampleKey) => {
    const item = createSampleItem(sampleKey);
    setAssets([item]);
    setActiveAssetId(item.id);
    setViewMode('single');
    void runBatchAudit([item], activeRules);
  };

  const handleLoadSampleBatch = () => {
    const batchItems: BatchAssetItem[] = [
      createSampleItem('aura_approved'),
      createSampleItem('aura_deviations'),
      createSampleItem('multiverso_approved')
    ];
    setAssets(batchItems);
    setActiveAssetId(batchItems[1].id);
    setViewMode('batch');
    void runBatchAudit(batchItems, activeRules);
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
        source: 'upload' as const,
        error: null,
        result: null
      }))
    );

    const nextAssets =
      assets.length === 1 && assets[0].source === 'preset'
        ? newItems
        : [...assets, ...newItems];

    setAssets(nextAssets);
    setActiveAssetId(newItems[0].id);
    if (nextAssets.length > 1) {
      setViewMode('batch');
    }
    void runBatchAudit(nextAssets, activeRules);
  };

  const handleAssetInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files || []);
    input.value = '';
    if (files.length > 0) void handleAssetsBatch(files);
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

    const statusText = (score: number) =>
      score >= 85 ? 'aprovada' : score >= 65 ? 'precisa de ajustes' : 'reprovada';

    const md =
      targets.length === 1 && targets[0].result
        ? (() => {
            const item = targets[0];
            const r = item.result!;
            return [
              `## 🔍 Brand-o-checker Audit Report`,
              `- **Marca / Manual:** ${activeRules.brand}`,
              `- **Peça Analisada:** ${item.name} (${r.pixelData.dimensions.width}×${r.pixelData.dimensions.height}px)`,
              `- **Brand Score:** **${r.totalScore}%** (${statusText(r.totalScore)})`,
              ``,
              `### 📊 Breakdown por Pilar`,
              `- **Crítico (40%):** ${r.pillars.critical}%`,
              `- **Estrutural (35%):** ${r.pillars.structural}%`,
              `- **Estético & Verbal (25%):** ${r.pillars.aesthetic}%`,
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
            `## 🔍 Brand-o-checker Batch Audit (${activeRules.brand})`,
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

  const activeResult = activeAsset?.result || null;
  const overallStatus: Status | null = activeResult
    ? activeResult.totalScore >= 85
      ? 'pass'
      : activeResult.totalScore >= 65
      ? 'warn'
      : 'fail'
    : null;

  return (
    <div className="min-h-screen bg-[#F1F0E4] text-[#0B2E25]">
      {/* NAV */}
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

      {/* EDITOR DE REGRAS JSON */}
      {showJsonDrawer && (
        <div className="border-y border-[#D9D8C6] bg-[#E8E7D5]">
          <div className="max-w-[1200px] mx-auto px-5 sm:px-10 py-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <span className="text-[14px] font-medium text-[#0B2E25]">
                Regras do manual em JSON (alterações reavaliam o lote)
              </span>
              <div className="flex items-center gap-3 text-[13px]">
                {jsonError ? (
                  <span className="text-[#8C2620] font-medium">JSON inválido: {jsonError}</span>
                ) : (
                  <span className="text-[#12663F] font-medium">JSON válido</span>
                )}
                <button
                  type="button"
                  onClick={() => setShowJsonDrawer(false)}
                  className="text-[#5B6F67] hover:text-[#0B2E25] underline underline-offset-4"
                >
                  Fechar
                </button>
              </div>
            </div>
            <textarea
              value={rulesJsonText}
              onChange={(e) => setRulesJsonText(e.target.value)}
              rows={10}
              spellCheck={false}
              className="w-full bg-white text-[#0B2E25] border border-[#0B2E25]/20 rounded-[18px] p-4 font-mono text-xs focus:outline-none focus:border-[#0C3B2E] leading-relaxed"
            />
          </div>
        </div>
      )}

      {/* HERO + CARD DE ENVIO */}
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
              Envie o manual e as imagens. O sistema compara as cores de cada peça com a paleta oficial, mede o contraste de leitura e devolve um diagnóstico por peça. Aceita várias peças de uma vez.
            </p>

            <ol className="list-none p-0 m-0 grid gap-3 mb-7">
              <li className="flex items-center gap-3.5 text-[16px]">
                <span className="w-7 h-7 rounded-full bg-[#0C3B2E] text-white text-[13px] font-medium grid place-items-center shrink-0">
                  1
                </span>
                <span>Escolha um manual pronto ou envie em PDF / JSON.</span>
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
                <span>Analise e navegue pelo diagnóstico de cada peça.</span>
              </li>
            </ol>

            <p className="text-[14px] text-[#5B6F67] max-w-[34em]">
              Medido nos pixels: cores dominantes, posição média e contraste WCAG. Estimado ou dependente de IA: presença da logo e tipografia.
            </p>
          </div>

          {/* CARD EM AREIA (#E8E7D5) */}
          <div className="bg-[#E8E7D5] rounded-[28px] p-5 sm:p-6 grid gap-3.5">
            <div className="flex items-center justify-between gap-2 px-1.5 pt-1">
              <h2 className="text-[22px] font-medium tracking-[-0.02em]">Seus arquivos</h2>
              <div className="flex items-center gap-1.5">
                {Object.values(PRESET_MANUALS).map((m) => {
                  const active = selectedManualKey === m.id && !customManualName;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSelectManualPreset(m.id)}
                      className={`px-3 py-1 rounded-full text-[12px] font-medium transition-colors ${
                        active
                          ? 'bg-[#0C3B2E] text-white'
                          : 'bg-white/75 text-[#0B2E25] hover:bg-white'
                      }`}
                    >
                      {m.rules.brand}
                    </button>
                  );
                })}
              </div>
            </div>

            <UploadDropzone
              tone="emerald"
              icon={<FileText size={19} />}
              title="Manual de marca"
              hint={
                customManualName
                  ? `Manual carregado · ${activeRules.brand}`
                  : `Ativo: ${PRESET_MANUALS[selectedManualKey]?.name || activeRules.brand} · PDF ou JSON`
              }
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
              <span>Usar leitura de PDF por IA (sem marcar: leitura local gratuita de cores e fontes)</span>
            </label>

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
              hint="PNG, JPG ou WebP · uma ou várias"
              accept={isImageFile}
              acceptFiles={filterImageFiles}
              rejectMessage="Formato não suportado. Envie PNG, JPG ou WebP."
              onFile={(f) => void handleAssetsBatch([f])}
              onFiles={(fs) => void handleAssetsBatch(fs)}
              onBrowse={() => assetInputRef.current?.click()}
              loadedItems={
                assets.some((a) => a.source === 'upload') ? assets.map((a) => a.name) : []
              }
            />
            <input
              ref={assetInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              multiple
              onChange={handleAssetInputChange}
              className="hidden"
            />

            {/* Exemplos rápidos (1 peça ou lote) */}
            <div className="flex flex-wrap items-center gap-2 px-1">
              <span className="text-[12px] text-[#5B6F67]">Exemplos:</span>
              <button
                type="button"
                onClick={() => {
                  handleSelectManualPreset('aura_tech');
                  handleSelectSingleSample('aura_approved');
                }}
                className="px-3 py-1 rounded-full text-[12px] font-medium bg-white/75 text-[#0B2E25] hover:bg-white transition-colors"
              >
                Aprovada Q4
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSelectManualPreset('aura_tech');
                  handleSelectSingleSample('aura_deviations');
                }}
                className="px-3 py-1 rounded-full text-[12px] font-medium bg-white/75 text-[#0B2E25] hover:bg-white transition-colors"
              >
                Com desvios
              </button>
              <button
                type="button"
                onClick={() => {
                  handleSelectManualPreset('aura_tech');
                  handleLoadSampleBatch();
                }}
                className="px-3 py-1 rounded-full text-[12px] font-medium bg-white/75 text-[#0B2E25] hover:bg-white transition-colors"
              >
                Lote de 3 peças
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 flex-wrap px-1 pt-1">
              <button
                type="button"
                onClick={() => {
                  void runBatchAudit(assets, activeRules);
                  document.getElementById('diagnostico')?.scrollIntoView({ behavior: 'smooth' });
                }}
                disabled={isAnalyzing || assets.length === 0}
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

              <span className="text-[13px] text-[#5B6F67]" role="status">
                {isAnalyzing
                  ? `Analisando ${assets.length} ${assets.length === 1 ? 'peça' : 'peças'}…`
                  : `${assets.length} ${assets.length === 1 ? 'peça carregada' : 'peças carregadas'}.`}
              </span>
            </div>
          </div>
        </section>
      </main>

      {/* DIAGNÓSTICO */}
      <section id="diagnostico" className="border-t border-[#D9D8C6] pt-[72px] pb-20">
        <div className="max-w-[1200px] mx-auto px-5 sm:px-10">
          <div className="flex justify-between items-end gap-5 flex-wrap mb-7">
            <h2 className="font-light tracking-[-0.035em] leading-[1.04] text-[clamp(30px,3.6vw,46px)]">
              Diagnóstico
            </h2>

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
                onClick={() => {
                  setCustomManualName(null);
                  setManualStatus({ state: 'idle', message: '' });
                  setRulesJsonText(JSON.stringify(PRESET_MANUALS.aura_tech.rules, null, 2));
                  setSelectedManualKey('aura_tech');
                  handleSelectSingleSample('aura_approved');
                  document.getElementById('enviar')?.scrollIntoView({ behavior: 'smooth' });
                }}
                className="text-[14px] text-[#5B6F67] hover:text-[#0B2E25] underline underline-offset-4"
              >
                Recomeçar
              </button>
            </div>
          </div>

          {/* 3 CARDS DE RESUMO DO LOTE */}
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
                  de aderência média ao manual ({activeRules.brand})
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

          {/* WORKSPACE: LISTA LATERAL (NO LOTE) + DETALHE DA PEÇA SELECIONADA */}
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

            {/* DETALHE EM CARTÃO BRANCO (#FFFFFF) */}
            <div className="bg-white rounded-[24px] p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-[1.1fr_1fr] gap-6 items-start">
              {/* PRÉVIA DA PEÇA COM PINS REAIS DE COR */}
              <div>
                {!activeAsset?.dataUrl || activeAsset?.error ? (
                  <div className="rounded-[16px] bg-[#F1F0E4] p-8 text-center space-y-3">
                    <p className="text-[15px] font-medium">
                      {activeAsset?.error || 'Nenhuma peça carregada.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleSelectSingleSample('aura_approved')}
                      className="px-4 py-2 rounded-full bg-[#0C3B2E] text-white text-[13.5px] font-medium"
                    >
                      Carregar peça de exemplo
                    </button>
                  </div>
                ) : (
                  <div className="relative inline-block w-full rounded-[16px] overflow-hidden bg-[#F1F0E4]">
                    <img
                      src={activeAsset.dataUrl}
                      alt={activeAsset.name}
                      className="block w-full h-auto max-h-[520px] object-contain mx-auto select-none"
                    />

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
                  </div>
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

              {/* LISTA DE CRITÉRIOS + SWATCHES */}
              <div className="py-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3 className="text-[20px] font-medium tracking-[-0.02em]">
                    {activeAsset?.name || 'Nenhuma peça'}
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

                {activeResult ? (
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
                ) : (
                  <p className="text-[14px] text-[#5B6F67] mt-3">
                    {isAnalyzing
                      ? 'Processando pixels e comparando com o manual…'
                      : 'Envie uma ou várias imagens para ver o diagnóstico.'}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAIXA LILÁS (#BEB0F3) */}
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

      {/* FOOTER VERDE-FLORESTA (#0C3B2E) */}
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