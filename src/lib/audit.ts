import type { AnalysisResult, BrandRules, ChecklistItem, EdgePairMeasure, Measurements, Status, TokenShare } from '../types';
import type { DeviationAnalysis } from './deviation';
import { MIN_TOKEN_EDGES } from './deviation';
import { parseShare } from './proportions';

/** Tolerância padrão (em ΔE2000) quando o manual não define uma. */
export const DEFAULT_TOLERANCE_DE = 8;

// Pesos relativos dos pilares medidos. Só entram na nota os que foram medidos nesta peça;
// os pesos são renormalizados para somar 100.
const BASE_WEIGHTS = { adherence: 50, proportion: 20, contrast: 30 };

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

export interface DominantContrast {
  bestContrast: number;
  contrastPair: string[];
}

export interface AuditOutput {
  totalScore: number;
  pillars: AnalysisResult['pillars'];
  checklist: ChecklistItem[];
  measurements?: Measurements;
}

/** distância (em pontos percentuais) até a faixa; 0 = dentro */
const outsideBy = (v: number, min: number, max: number) => Math.max(0, min - v, v - max);
const shareStatus = (d: number): Status => (d <= 5 ? 'pass' : d <= 15 ? 'warn' : 'fail');

export function buildAudit(a: DeviationAnalysis | null, rules: BrandRules, dominant: DominantContrast): AuditOutput {
  const tol = rules.palette?.toleranceDeltaE ?? DEFAULT_TOLERANCE_DE;
  const minWcag = rules.contrast?.minWcagRatio ?? 4.5;
  const prov = rules.provenance;
  const usable = a !== null && a.evaluablePixels > 0;

  const checklist: ChecklistItem[] = [];
  let adherence: number | null = null;
  let proportion: number | null = null;
  let contrast: number | null = null;

  // ---------------------------------------------------------------- Paleta
  if (!usable) {
    checklist.push({
      id: 'chk-palette',
      pillar: 'Cor',
      title: 'Aderência à paleta (pixels)',
      status: 'warn',
      metric: 'Sem paleta definida',
      description: 'A fonte carregada não possui códigos hex na paleta. Edite o JSON ou use o Raio-X do manual para incluir as cores oficiais.',
      measured: false
    });
  } else {
    adherence = clamp(100 - a.offPercent);
    const top = a.groups[0];
    checklist.push({
      id: 'chk-palette',
      pillar: 'Cor',
      title: 'Aderência à paleta (pixels)',
      status: adherence >= 85 ? 'pass' : adherence >= 60 ? 'warn' : 'fail',
      metric: `${fmt(a.offPercent)}% da área fora da paleta`,
      description: top
        ? `Maior desvio: ${top.hex} (${fmt(top.percent)}% da área), mais perto de ${top.nearestName} (${top.nearestHex}) com ΔE ${fmt(top.deltaE)}. Veja a aba Desvios.`
        : `Todas as cores medidas estão dentro de ΔE ≤ ${tol} da paleta oficial.`,
      measured: true,
      ruleRef: prov?.palette
    });
  }

  // ------------------------------------------------------------- Proporção
  let tokenShares: TokenShare[] = [];
  if (usable) {
    tokenShares = a.tokenShares.map((t) => {
      const range = parseShare(t.expectedShare);
      const base: TokenShare = {
        hex: t.hex,
        name: t.name,
        percentOfPiece: t.percentOfPiece,
        percentOfBrandArea: t.percentOfBrandArea
      };
      if (!range) return base;
      const d = outsideBy(t.percentOfBrandArea, range.min, range.max);
      return { ...base, expectedLabel: range.label, expectedMin: range.min, expectedMax: range.max, distance: d, status: shareStatus(d) };
    });
  }
  const rated = tokenShares.filter((t) => t.expectedMin !== undefined);
  const enoughBrandArea = usable && a.brandAreaPercent >= 5;

  if (rated.length > 0 && enoughBrandArea) {
    proportion = clamp(rated.reduce((s, t) => s + Math.max(0, 100 - (t.distance ?? 0) * 4), 0) / rated.length);
    const worstStatus: Status = rated.some((t) => t.status === 'fail') ? 'fail' : rated.some((t) => t.status === 'warn') ? 'warn' : 'pass';
    const inRange = rated.filter((t) => (t.distance ?? 0) === 0).length;
    const worst = [...rated].sort((x, y) => (y.distance ?? 0) - (x.distance ?? 0))[0];
    checklist.push({
      id: 'chk-proportion',
      pillar: 'Cor',
      title: 'Proporção cromática',
      status: worstStatus,
      metric: `${inRange} de ${rated.length} cores na faixa do manual`,
      description:
        (worst.distance ?? 0) === 0
          ? 'Todas as cores com proporção definida no manual estão dentro da faixa.'
          : `${worst.name} ocupa ${fmt(worst.percentOfBrandArea)}% da área da marca; o manual pede ${worst.expectedLabel}.`,
      measured: true,
      ruleRef: prov?.proportion
    });
  } else {
    checklist.push({
      id: 'chk-proportion',
      pillar: 'Cor',
      title: 'Proporção cromática',
      status: 'warn',
      metric: rated.length === 0 ? 'Manual sem proporção legível' : 'Pouca área na paleta para medir',
      description:
        rated.length === 0
          ? 'Nenhuma cor tem expectedShare no formato "50%" ou "15-30%". Defina no JSON para a proporção entrar na nota.'
          : 'Menos de 5% da peça casa com a paleta; a proporção não seria confiável.',
      measured: false
    });
  }

  // ------------------------------------------------------------- Contraste
  let edgePairs: EdgePairMeasure[] = [];
  if (usable && a.lowContrastEdgePercent !== null) {
    edgePairs = a.edgePairs;
    const low = a.lowContrastEdgePercent;
    contrast = clamp(100 - low);
    const worst = a.edgePairs.filter((p) => p.low).sort((x, y) => y.percent - x.percent)[0];
    checklist.push({
      id: 'chk-contrast',
      pillar: 'Contraste',
      title: 'Contraste nas bordas entre cores da marca',
      status: low <= 10 ? 'pass' : low <= 35 ? 'warn' : 'fail',
      metric: `${fmt(low)}% das bordas abaixo de ${minWcag}:1`,
      description: worst
        ? `${worst.aName} ↔ ${worst.bName}: ${fmt(worst.ratio)}:1 em ${fmt(worst.percent)}% das bordas. Em formas decorativas pode ser aceitável; em texto, não.`
        : `Todas as combinações de cores da marca que se tocam atendem ${minWcag}:1.`,
      measured: true,
      ruleRef: prov?.contrast
    });
  } else {
    // poucas bordas entre cores oficiais: estimativa pelas cores dominantes, dita como estimativa
    const pass = dominant.bestContrast >= minWcag;
    contrast = pass ? 98 : Math.max(35, Math.round((dominant.bestContrast / minWcag) * 85));
    checklist.push({
      id: 'chk-contrast',
      pillar: 'Contraste',
      title: 'Contraste (estimado)',
      status: pass ? 'pass' : 'fail',
      metric: `${fmt(dominant.bestContrast)}:1 (mín. ${minWcag}:1)`,
      description: `Havia menos de ${MIN_TOKEN_EDGES} bordas entre cores da marca para medir; estimado pelo maior contraste entre cores dominantes (${dominant.contrastPair[0]} e ${dominant.contrastPair[1]}).`,
      measured: true,
      ruleRef: prov?.contrast
    });
  }

  // ------------------------------------------------------------------ Nota
  const active: Record<'adherence' | 'proportion' | 'contrast', number> = {
    adherence: adherence !== null ? BASE_WEIGHTS.adherence : 0,
    proportion: proportion !== null ? BASE_WEIGHTS.proportion : 0,
    contrast: contrast !== null ? BASE_WEIGHTS.contrast : 0
  };
  const totalW = active.adherence + active.proportion + active.contrast || 1;
  const weights = {
    adherence: Math.round((active.adherence / totalW) * 100),
    proportion: Math.round((active.proportion / totalW) * 100),
    contrast: Math.round((active.contrast / totalW) * 100)
  };
  const totalScore = Math.round(
    ((adherence ?? 0) * active.adherence + (proportion ?? 0) * active.proportion + (contrast ?? 0) * active.contrast) / totalW
  );

  const measurements: Measurements | undefined = usable
    ? {
        offPercent: a.offPercent,
        tokenShares,
        brandAreaPercent: a.brandAreaPercent,
        edgePairs,
        tokenEdgeCount: a.tokenEdgeCount,
        lowContrastEdgePercent: a.lowContrastEdgePercent,
        minWcag,
        toleranceDeltaE: tol,
        weights
      }
    : undefined;

  return { totalScore, pillars: { adherence, proportion, contrast }, checklist, measurements };
}
