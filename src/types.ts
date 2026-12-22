export type Status = 'pass' | 'warn' | 'fail';
export type SampleKey = 'aura_approved' | 'aura_deviations' | 'multiverso_approved';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface PaletteColor {
  name: string;
  hex: string;
  role: string;
  expectedShare: string;
}

// Todos os campos são opcionais: o JSON é editável ao vivo e pode vir incompleto.
// palette.toleranceDeltaE é em ΔE2000 (CIEDE2000): ~2 = diferença quase imperceptível, ~8 = padrão, >12 = frouxo.
export interface BrandRules {
  brand?: string;
  palette?: { toleranceDeltaE?: number; colors?: PaletteColor[] };
  typography?: {
    primaryFont?: string;
    secondaryFont?: string;
    minHierarchyRatio?: number;
    forbiddenStyles?: string[];
  };
  logo?: { clearspaceModule?: string; minMarginPercent?: number; allowedBackgrounds?: string[] };
  contrast?: { minWcagRatio?: number };
  artDirection?: { style?: string; toneOfVoice?: string };
  /** de qual página/trecho do manual veio cada regra medida (preenchido na leitura local do PDF) */
  provenance?: Partial<Record<'palette' | 'proportion' | 'contrast', { page: number; text: string }>>;
}

export interface VoiceGuide {
  description?: string;
  traits?: string[];
  dos?: string[];
  donts?: string[];
}

export interface StyleGuide {
  summary?: string;
  toneOfVoice?: VoiceGuide;
  artDirection?: VoiceGuide;
  colors?: { name: string; hex: string; group: string; usage: string }[];
  typography?: { label: string; role: string; weights: string; page: number; box: number[] }[];
  typeScale?: { level: string; spec: string }[];
  logoRules?: string[];
  misuses?: { label: string; page: number; box: number[] }[];
  /** box = [ymin, xmin, ymax, xmax] de 0 a 1000 */
  logos?: { label: string; page: number; box: number[] }[];
}

export interface PresetManual {
  id: string;
  name: string;
  fileName: string;
  updatedAt: string;
  rules: BrandRules;
}

export interface ExtractedColor {
  extractedHex: string;
  percentage: number;
  closestOfficial: PaletteColor;
  deltaE: number;
  isCompliant: boolean;
}

export interface PixelData {
  colors: ExtractedColor[];
  bestContrast: number;
  contrastPair: string[];
  dimensions: { width: number; height: number };
}

export interface TypographyAnalysis {
  detectedStyle: string;
  confidence: number;
  matchStatus: Status;
  hierarchyRatio: string;
  note: string;
}

export interface Annotation {
  id: string;
  type: Status;
  pillar: string;
  label: string;
  detail: string;
  box: { top: string; left: string; width: string; height: string };
}

export interface ChecklistItem {
  id: string;
  pillar: string;
  title: string;
  status: Status;
  metric: string;
  description: string;
  /** false = não foi medido e NÃO entra na nota */
  measured?: boolean;
  /** de onde no manual vem a regra */
  ruleRef?: { page: number; text: string };
}

export interface TokenShare {
  hex: string;
  name: string;
  /** % da peça (área avaliada) que casa com este token */
  percentOfPiece: number;
  /** % da área que está na paleta (base da conferência de proporção) */
  percentOfBrandArea: number;
  expectedLabel?: string;
  expectedMin?: number;
  expectedMax?: number;
  /** pontos percentuais fora da faixa (0 = dentro) */
  distance?: number;
  status?: Status;
}

export interface EdgePairMeasure {
  aHex: string;
  aName: string;
  bHex: string;
  bName: string;
  ratio: number;
  /** % das bordas entre cores da marca que são esse par */
  percent: number;
  low: boolean;
}

export interface Measurements {
  offPercent: number;
  tokenShares: TokenShare[];
  /** % da peça que está na paleta */
  brandAreaPercent: number;
  edgePairs: EdgePairMeasure[];
  tokenEdgeCount: number;
  lowContrastEdgePercent: number | null;
  minWcag: number;
  toleranceDeltaE: number;
  /** pesos efetivos (somam 100) dos pilares que entraram na nota */
  weights: { adherence: number; proportion: number; contrast: number };
}

export interface AnalysisResult {
  totalScore: number;
  /** nota (0–100) de cada pilar medido; null = não medido nesta peça */
  pillars: { adherence: number | null; proportion: number | null; contrast: number | null };
  measurements?: Measurements;
  pixelData: PixelData;
  typographyAnalysis: TypographyAnalysis;
  annotations: Annotation[];
  checklist: ChecklistItem[];
  timestamp: string;
}
