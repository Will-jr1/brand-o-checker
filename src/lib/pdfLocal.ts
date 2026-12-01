import type { BrandRules, PaletteColor } from '../types';
import { findColorBlocks } from './colorBlocks';
import type { ColorBlock } from './colorBlocks';
import { mineRules } from './manualXray';
import type { ManualXray } from './manualXray';
import { parseProportionText, parseWcagMin } from './proportions';

export interface ExtractedBrandTokens {
  brand: string;
  hexColors: string[];
  rgbColorsAsHex: string[];
  pantoneCodes: string[];
  colorProportions: string[];
  fonts: string[];
  fontSizesPt: string[];
  minLogoSizes: string[];
  logoRules: string[];
  forbiddenTerms: string[];
  vocabularyKeywords: string[];
  toneAndArtNotes: string[];
  contrastNotes: string[];
}

export interface LocalPdfExtractionOutput {
  rules: BrandRules;
  warnings: string[];
  tokens: ExtractedBrandTokens;
  colorBlocks: ColorBlock[];
  xray: ManualXray;
}

const KNOWN_BRAND_FONTS = [
  'RD Modern',
  'RD Contrast',
  'Space Grotesk',
  'Inter Tight',
  'Inter',
  'DM Sans',
  'Newsreader',
  'Plus Jakarta Sans',
  'Montserrat',
  'Poppins',
  'Roboto',
  'Open Sans',
  'Lato',
  'Helvetica Neue',
  'Helvetica',
  'Arial',
  'Georgia'
];

const NOISE_WORDS = new Set([
  'BRANDBOOK',
  'MENU',
  'ÍNDICE',
  'INDICE',
  'INTRODUÇÃO',
  'INTRODUCAO',
  'ESTRATÉGIA',
  'ESTRATEGIA',
  'TERRITÓRIOS',
  'TERRITORIOS',
  'PROPÓSITO',
  'PROPOSITO',
  'INSIGHT',
  'TOM DE VOZ',
  'NÃO CABE',
  'NAO CABE',
  'EXEMPLOS',
  'DIRETRIZES',
  'VOCABULÁRIO',
  'VOCABULARIO',
  'IDENTIDADE',
  'VISUAL',
  'VERBAL',
  'NOSSO LOGO',
  'NOSSOS CORES',
  'NOSSAS CORES',
  'NOSSA FONTE',
  'NOSSOS ÍCONES',
  'NOSSOS ICONES',
  'NOSSOS ELEMENTOS',
  'NOSSAS ILUSTRAÇÕES',
  'NOSSAS FOTOS',
  'EM USO',
  'PAPELARIA',
  'DIGITAL',
  'PRINCIPAIS',
  'CORES SECUNDÁRIAS',
  'CORES SECUNDARIAS',
  'PROPORÇÃO CROMÁTICA',
  'PROPORCAO CROMATICA',
  'CONTRASTES E COMBINAÇÕES',
  'CONTRASTES E COMBINACOES',
  'NÃO FAZER',
  'NAO FAZER',
  'CASTING',
  'ACTING',
  'CENÁRIO',
  'CENARIO',
  'ILUMINAÇÃO',
  'ILUMINACAO',
  'ENQUADRAMENTO',
  'CONSTRUÇÃO',
  'CONSTRUCAO'
]);

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [clampByte(r), clampByte(g), clampByte(b)]
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

function inferBrandName(text: string, fileName: string): string {
  const brandbookMatch = text.match(/Brandbook\s+([A-ZÀ-Ú][A-Za-zÀ-ú0-9\s]{1,28})/i);
  if (brandbookMatch?.[1]) {
    const candidate = brandbookMatch[1].trim().split(/\s+(?:©|Prévia|Work|Índice|Menu)/i)[0].trim();
    if (candidate.length >= 2 && candidate.length <= 28) return candidate;
  }

  const somosMatch = text.match(/Somos\s+([A-ZÀ-Ú][A-Za-zÀ-ú0-9\s]{1,24})/i);
  if (somosMatch?.[1]) {
    const candidate = somosMatch[1].trim().split(/[.\n]/)[0].trim();
    if (candidate.length >= 2 && candidate.length <= 24) return candidate;
  }

  return fileName
    .replace(/\.(pdf|json)$/i, '')
    .replace(/^[\d_]+/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b(brandbook|compactado|compressed|manual|guia|v\d+(\.\d+)?)\b/gi, '')
    .trim() || 'Marca do Manual';
}

function extractTokensFromText(
  text: string,
  fileName: string,
  pdfFonts: string[] = []
): ExtractedBrandTokens {
  const brand = inferBrandName(text, fileName);

  // 1. HEX
  const hexMatches = text.match(/#[0-9A-Fa-f]{6}\b/g) || [];
  const hexColors = unique(hexMatches.map((h) => h.toUpperCase()));

  // 2. RGB (ex.: "10 47 42" após rgb ou "rgb(10, 47, 42)")
  const rgbColorsAsHex: string[] = [];
  const fnRgbMatches = text.matchAll(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/gi);
  for (const m of fnRgbMatches) {
    rgbColorsAsHex.push(rgbToHex(Number(m[1]), Number(m[2]), Number(m[3])));
  }
  const blockRgbMatches = text.matchAll(/\brgb\b[\s\S]{0,40}?\b(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\b/gi);
  for (const m of blockRgbMatches) {
    const r = Number(m[1]);
    const g = Number(m[2]);
    const b = Number(m[3]);
    if (r <= 255 && g <= 255 && b <= 255) {
      rgbColorsAsHex.push(rgbToHex(r, g, b));
    }
  }

  // 3. Pantone
  const pantoneMatches = text.match(/\b\d{3,4}[cCuUmM]\b/g) || [];
  const pantoneCodes = unique(pantoneMatches.map((p) => p.toUpperCase()));

  // 4. Proporções cromáticas
  const colorProportions: string[] = [];
  const propRegex = /(50%|35%|15%|20%|10%|30%|60%|70%|75%)[^.\n]{0,70}/g;
  for (const m of text.matchAll(propRegex)) {
    const snippet = m[0].replace(/\s+/g, ' ').trim();
    if (/cor|reconhecimento|composi|destaque|neutra|principal|secund/i.test(snippet)) {
      colorProportions.push(snippet);
    }
  }

  // 5. Fontes: nomes reais lidos pelo pdf.js (mais usadas primeiro) + marcas conhecidas citadas no texto
  const fonts: string[] = [...pdfFonts];
  for (const fontName of KNOWN_BRAND_FONTS) {
    const escaped = fontName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${escaped}\\b`, 'i').test(text)) {
      fonts.push(fontName);
    }
  }

  // 6. Tamanhos / escalas tipográficas em pt
  const ptMatches = text.match(/(?:>\s*)?\d{1,2}(?:\s*[-–]\s*\d{1,2})?\s*pt\b/gi) || [];
  const fontSizesPt = unique(ptMatches.map((s) => s.replace(/\s+/g, ' ').trim()));

  // 7. Redução mínima e regras de logo
  const minSizeMatches = text.match(/\b\d{2,3}\s*(?:px|mm)\b/gi) || [];
  const minLogoSizes = unique(minSizeMatches.map((s) => s.replace(/\s+/g, ' ').trim()));

  const logoRules: string[] = [];
  const notOfficialMatch = text.match(/Não somos[^.\n]{0,90}/i);
  if (notOfficialMatch) logoRules.push(notOfficialMatch[0].replace(/\s+/g, ' ').trim());

  const forbiddenLogoLines = text.match(/Não\s+(?:use\s+bordas|altere\s+nosso\s+desenho|distorça|replique|mude\s+a\s+estrutura|use\s+sombras)[^.\n]*/gi) || [];
  for (const fl of forbiddenLogoLines) {
    logoRules.push(fl.replace(/\s+/g, ' ').trim());
  }

  if (/área de proteção/i.test(text)) {
    logoRules.push('Possui regra de área de proteção (ex.: altura da letra "a" / módulo)');
  }
  if (/tagline/i.test(text)) {
    logoRules.push('Possui versão com tagline institucional');
  }

  // 8. Termos proibidos / antipadrões ("Não cabe" / "Não fazer" em fotos)
  const forbiddenTerms: string[] = [];
  const antiPatterns = [
    'Tom Arrogante',
    'Excesso de informalidade',
    'Tom frio',
    'impessoal',
    'Discurso vazio',
    'greenwashing',
    'Imagens plasticas e não naturais',
    'Imagens não reais ou com muitos tratamentos',
    'Foco na doença',
    'Foco somente em remédios',
    'Não usamos circulo perfeito para nossa construção'
  ];
  for (const ap of antiPatterns) {
    if (new RegExp(ap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(text)) {
      forbiddenTerms.push(ap);
    }
  }

  // 9. Vocabulário (palavras em caixa alta isoladas após "Vocabulário")
  const vocabSection = text.split(/Vocabulário/i)[1]?.slice(0, 900) || '';
  const upperWords = vocabSection.match(/\b[A-ZÀ-Ú]{4,}(?:\s+[A-ZÀ-Ú]{2,}){0,2}\b/g) || [];
  const vocabularyKeywords = unique(
    upperWords
      .map((w) => w.trim())
      .filter((w) => !NOISE_WORDS.has(w) && w.length <= 28)
  ).slice(0, 25);

  // 10. Tom de voz & direção de arte
  const toneAndArtNotes: string[] = [];
  const toneRegex = /(?:Amplitude & Potência|Zelo & Autenticidade|Pulso & Inteligência|biomimética|regra dos terços|composições centralizadas)[^.\n]{0,110}/gi;
  for (const m of text.matchAll(toneRegex)) {
    toneAndArtNotes.push(m[0].replace(/\s+/g, ' ').trim());
  }

  // 11. Contraste
  const contrastNotes: string[] = [];
  const contrastMatches = text.match(/\b(?:AAA|AA18|AA)\b[^.\n]{0,80}/g) || [];
  for (const cm of contrastMatches) {
    const clean = cm.replace(/\s+/g, ' ').trim();
    if (/contraste|texto|título|marketing/i.test(clean)) {
      contrastNotes.push(clean);
    }
  }

  return {
    brand,
    hexColors,
    rgbColorsAsHex: unique(rgbColorsAsHex),
    pantoneCodes,
    colorProportions: unique(colorProportions).slice(0, 6),
    fonts: unique(fonts),
    fontSizesPt,
    minLogoSizes,
    logoRules: unique(logoRules),
    forbiddenTerms: unique(forbiddenTerms),
    vocabularyKeywords,
    toneAndArtNotes: unique(toneAndArtNotes).slice(0, 6),
    contrastNotes: unique(contrastNotes).slice(0, 6)
  };
}

export async function extractTokensFromPdfLocal(
  file: File,
  onProgress?: (done: number, total: number) => void
): Promise<LocalPdfExtractionOutput> {
  onProgress?.(0, 1);
  // pdf.js carregado sob demanda (fica fora do bundle inicial)
  const { readPdf } = await import('./pdfText');
  const { lines, pageRunCount, numPages, fonts: pdfFonts, sizes } = await readPdf(file, onProgress);

  // Texto em ordem de leitura, uma célula por linha (os tokens "#0"+"C3"+"B2E" já vêm emendados)
  const text = lines.map((l) => l.text).join('\n');
  const colorBlocks = findColorBlocks(lines);

  const tokens = extractTokensFromText(text, file.name, pdfFonts.slice(0, 4).map((f) => f.name));

  const minedRules = mineRules(lines);

  // Paleta: blocos de cor primeiro (têm nome/RGB/CMYK/Pantone); HEX/RGB soltos no texto entram depois
  const paletteColors: PaletteColor[] = colorBlocks.slice(0, 12).map((b, idx) => ({
    name: b.name ? `${b.name} (${b.hex})` : idx < 4 ? `Cor ${idx + 1} (${b.hex})` : `Secundária ${idx - 3} (${b.hex})`,
    hex: b.hex,
    role: idx < 4 ? 'Principal' : 'Secundária',
    expectedShare: '—'
  }));
  const inBlocks = new Set(colorBlocks.map((b) => b.hex));
  const leftovers = unique([...tokens.hexColors, ...tokens.rgbColorsAsHex]).filter((h) => !inBlocks.has(h));
  for (const hex of leftovers) {
    if (paletteColors.length >= 12) break;
    const idx = paletteColors.length;
    paletteColors.push({
      name: idx < 4 ? `Cor ${idx + 1} (${hex})` : `Secundária ${idx - 3} (${hex})`,
      hex,
      role: idx < 4 ? 'Principal' : 'Secundária',
      expectedShare: '—'
    });
  }

  // Proporção cromática escrita no manual ("50% verde, 35% creme..."): liga cada % à cor pelo nome
  let proportionRule: (typeof minedRules)[number] | undefined;
  for (const r of minedRules.filter((r) => r.topic === 'cor' && r.text.includes('%'))) {
    const map = parseProportionText(r.text, paletteColors);
    if (map.size === 0) continue;
    proportionRule = proportionRule ?? r;
    for (const c of paletteColors) {
      const v = map.get(c.hex.toUpperCase());
      if (v && c.expectedShare === '—') c.expectedShare = v;
    }
  }

  // Nível WCAG citado no manual ("contraste AA" / "AAA")
  const wcagRule = minedRules.find((r) => r.topic === 'contraste' && parseWcagMin(r.text) !== null);
  const minWcag = wcagRule ? (parseWcagMin(wcagRule.text) as number) : 4.5;

  onProgress?.(numPages, numPages);

  const primaryFont = tokens.fonts[0] || '';
  const secondaryFont = tokens.fonts[1] || '';

  const topSizes = sizes
    .slice(0, 6)
    .map((s) => s.size)
    .sort((a, b) => a - b)
    .map((s) => `${s}pt`);

  const rules: BrandRules = {
    brand: tokens.brand,
    palette: {
      toleranceDeltaE: 8,
      colors: paletteColors
    },
    typography: {
      primaryFont,
      secondaryFont,
      minHierarchyRatio: 2.2,
      forbiddenStyles: tokens.forbiddenTerms.filter((t) => /circulo|fonte|itálico|display/i.test(t))
    },
    logo: {
      clearspaceModule:
        tokens.logoRules.find((r) => /área de proteção/i.test(r)) || '1.5x',
      minMarginPercent: 6,
      allowedBackgrounds: paletteColors.slice(0, 4).map((c) => c.hex)
    },
    contrast: {
      minWcagRatio: minWcag
    },
    provenance: {
      ...(colorBlocks.length > 0
        ? { palette: { page: colorBlocks[0].page, text: `${colorBlocks.length} cores com código lidas no manual` } }
        : {}),
      ...(proportionRule ? { proportion: { page: proportionRule.page, text: proportionRule.text } } : {}),
      ...(wcagRule ? { contrast: { page: wcagRule.page, text: wcagRule.text } } : {})
    },
    artDirection: {
      style: [
        ...tokens.toneAndArtNotes,
        tokens.fontSizesPt.length ? `Escala tipográfica: ${tokens.fontSizesPt.join(', ')}` : '',
        topSizes.length ? `Tamanhos mais usados no documento: ${topSizes.join(', ')}` : '',
        tokens.minLogoSizes.length ? `Redução mínima: ${tokens.minLogoSizes.join(', ')}` : ''
      ]
        .filter(Boolean)
        .join(' · '),
      toneOfVoice: [
        tokens.vocabularyKeywords.length
          ? `Vocabulário-chave: ${tokens.vocabularyKeywords.join(', ')}`
          : '',
        tokens.forbiddenTerms.length
          ? `Evitar / Não cabe: ${tokens.forbiddenTerms.join(', ')}`
          : ''
      ]
        .filter(Boolean)
        .join(' · ')
    }
  };

  const warnings: string[] = [];
  const withPantone = colorBlocks.filter((b) => b.pantone);
  if (withPantone.length > 0) {
    warnings.push(`Pantones: ${withPantone.map((b) => `${b.name ?? b.hex} → ${b.pantone}`).join('; ')}.`);
  } else if (tokens.pantoneCodes.length > 0) {
    warnings.push(`Pantones detectados: ${tokens.pantoneCodes.join(', ')}.`);
  }
  const sharesRead = paletteColors.filter((c) => c.expectedShare !== '—');
  if (sharesRead.length > 0) {
    warnings.push(`Proporção cromática lida do manual: ${sharesRead.map((c) => `${c.name.replace(/\s*\(#.*\)$/, '')} ${c.expectedShare}`).join(', ')}.`);
  }
  if (tokens.minLogoSizes.length > 0) {
    warnings.push(`Medidas de redução de logo: ${tokens.minLogoSizes.join(', ')}.`);
  }
  if (tokens.vocabularyKeywords.length > 0) {
    warnings.push(`${tokens.vocabularyKeywords.length} termos de vocabulário extraídos.`);
  }
  if (tokens.forbiddenTerms.length > 0) {
    warnings.push(`${tokens.forbiddenTerms.length} restrições/antipadrões extraídos.`);
  }
  if (pdfFonts.length > 0) {
    warnings.push(
      `Fontes embutidas mais usadas: ${pdfFonts.slice(0, 4).map((f) => f.name).join(', ')} (podem ser as do documento, não as da marca).`
    );
  }

  const emptyPages = pageRunCount.map((n, i) => (n === 0 ? i + 1 : 0)).filter(Boolean);
  if (emptyPages.length === numPages) {
    warnings.push(
      'O PDF não tem texto selecionável (escaneado ou texto convertido em curvas). Use o JSON manual ou o modo IA.'
    );
  } else if (emptyPages.length > 0) {
    warnings.push(
      `Páginas sem texto selecionável (cores/fontes nelas não foram lidas): ${emptyPages.join(', ')}.`
    );
  }
  if (paletteColors.length === 0) {
    warnings.push('Nenhum código HEX ou RGB explícito encontrado no texto do PDF; revise a paleta no JSON.');
  }

  const notRead: string[] = [];
  if (emptyPages.length > 0 && emptyPages.length < numPages) {
    notRead.push(`Páginas sem texto selecionável: ${emptyPages.join(', ')}`);
  }
  notRead.push('Logo, ilustrações e fotos do manual (o app lê texto, não desenhos)');
  if (colorBlocks.length === 0) notRead.push('Cores: nenhum código HEX/RGB escrito foi encontrado');
  if (pdfFonts.length === 0) notRead.push('Fontes: não foi possível identificar as fontes embutidas');
  notRead.push('Tipografia aplicada dentro de imagens e tom de voz fora do texto corrido');

  const xray: ManualXray = {
    fileName: file.name,
    numPages,
    pagesWithText: numPages - emptyPages.length,
    colors: colorBlocks,
    fonts: pdfFonts,
    sizes: sizes
      .slice(0, 6)
      .map((s) => s.size)
      .sort((a, b) => a - b),
    pantones: unique([...colorBlocks.map((b) => b.pantone ?? ''), ...tokens.pantoneCodes].filter(Boolean)),
    rules: minedRules,
    notRead
  };

  return { rules, warnings, tokens, colorBlocks, xray };
}

export async function extractRulesFromPdfLocal(
  file: File,
  onProgress?: (done: number, total: number) => void
): Promise<{ rules: BrandRules; warnings: string[] }> {
  const { rules, warnings } = await extractTokensFromPdfLocal(file, onProgress);
  return { rules, warnings };
}

export async function extractManualFromPdfLocal(
  file: File,
  onProgress?: (done: number, total: number) => void
): Promise<{ rules: BrandRules; warnings: string[]; xray: ManualXray }> {
  const { rules, warnings, xray } = await extractTokensFromPdfLocal(file, onProgress);
  return { rules, warnings, xray };
}
