import type { PaletteColor } from '../types';
import { deltaE2000, srgbToLab, parseHex, toHex, wcagRatio } from './color';
import type { Lab } from './color';

export interface DeviationGroup {
  /** cor média dos pixels fora da paleta */
  hex: string;
  /** % da área avaliada */
  percent: number;
  nearestHex: string;
  nearestName: string;
  deltaE: number;
}

export interface TokenShareRaw {
  hex: string;
  name: string;
  expectedShare: string;
  /** % da área avaliada que casa com este token */
  percentOfPiece: number;
  /** % da área que está na paleta */
  percentOfBrandArea: number;
}

export interface EdgePairRaw {
  aHex: string;
  aName: string;
  bHex: string;
  bName: string;
  ratio: number;
  percent: number;
  low: boolean;
}

export interface DeviationAnalysis {
  width: number;
  height: number;
  /** RGBA: pixels fora da paleta pintados de rosa, o resto transparente */
  overlay: Uint8ClampedArray<ArrayBuffer>;
  /** RGBA: a peça com os pixels fora da paleta trocados pelo token oficial mais próximo */
  snapped: Uint8ClampedArray<ArrayBuffer>;
  /** % da área avaliada (sem transparência e sem bordas) fora da paleta */
  offPercent: number;
  evaluablePixels: number;
  groups: DeviationGroup[];
  /** quanto cada cor oficial ocupa na peça */
  tokenShares: TokenShareRaw[];
  /** % da peça que está na paleta */
  brandAreaPercent: number;
  /** combinações de cores oficiais que se tocam, com o contraste WCAG de cada par */
  edgePairs: EdgePairRaw[];
  /** nº de cruzamentos de borda entre duas cores oficiais diferentes */
  tokenEdgeCount: number;
  /** % das bordas entre cores oficiais com contraste abaixo do mínimo; null se houve poucas bordas */
  lowContrastEdgePercent: number | null;
}

// Mesma métrica (CIEDE2000) em todo o app: mapa, checklist e nota concordam entre si.
const deltaE = (a: Lab, b: Lab) => deltaE2000(a, b);

// Diferença de soma RGB entre vizinhos a partir da qual o pixel é "borda" (antialiasing, contorno).
const EDGE_THRESHOLD = 48;
const ALPHA_MIN = 220;
/** abaixo disso, bordas entre cores oficiais são poucas demais para julgar contraste */
export const MIN_TOKEN_EDGES = 40;

export function analyzePixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  palette: PaletteColor[],
  toleranceDeltaE: number,
  minWcag = 4.5
): DeviationAnalysis | null {
  const tokens = palette
    .map((c) => {
      const rgb = parseHex(c.hex);
      return rgb ? { c, rgb, lab: srgbToLab(rgb[0], rgb[1], rgb[2]) } : null;
    })
    .filter((t): t is NonNullable<typeof t> => t !== null);
  if (tokens.length === 0) return null;

  const n = width * height;

  // cache do token mais próximo por cor quantizada (6 bits por canal)
  const cacheIdx = new Int16Array(1 << 18);
  const cacheD = new Float32Array(1 << 18).fill(-1);
  const nearestOf = (r: number, g: number, b: number) => {
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    if (cacheD[key] < 0) {
      const lab = srgbToLab((r >> 2 << 2) + 2, (g >> 2 << 2) + 2, (b >> 2 << 2) + 2);
      let best = 0;
      let bestD = Infinity;
      for (let i = 0; i < tokens.length; i++) {
        const d = deltaE(lab, tokens[i].lab);
        if (d < bestD) { bestD = d; best = i; }
      }
      cacheIdx[key] = best;
      cacheD[key] = bestD;
    }
    return { idx: cacheIdx[key], d: cacheD[key] };
  };

  // 1) pixels com transparência e bordas ficam de fora da medição de cor
  const skip = new Uint8Array(n); // 1 = transparente, 2 = borda
  for (let i = 0; i < n; i++) if (src[i * 4 + 3] < ALPHA_MIN) skip[i] = 1;

  const diff = (i: number, j: number) =>
    Math.abs(src[i * 4] - src[j * 4]) + Math.abs(src[i * 4 + 1] - src[j * 4 + 1]) + Math.abs(src[i * 4 + 2] - src[j * 4 + 2]);

  // pares de pixels vizinhos que formam uma borda (guardados para medir contraste depois)
  const crossings: { i: number; j: number; step: number }[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (skip[i] === 1) continue;
      if (x + 1 < width && skip[i + 1] !== 1 && diff(i, i + 1) > EDGE_THRESHOLD) {
        skip[i] = 2; skip[i + 1] = 2; crossings.push({ i, j: i + 1, step: 1 });
      }
      if (y + 1 < height && skip[i + width] !== 1 && diff(i, i + width) > EDGE_THRESHOLD) {
        skip[i] = 2; skip[i + width] = 2; crossings.push({ i, j: i + width, step: width });
      }
    }
  }

  // 2) candidatos a desvio + quanto cada token ocupa
  const offRaw = new Uint8Array(n);
  const shareCount = new Float64Array(tokens.length);
  let evaluable = 0;
  let brandPixels = 0;
  for (let i = 0; i < n; i++) {
    if (skip[i] !== 0) continue;
    evaluable++;
    const { idx, d } = nearestOf(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]);
    if (d > toleranceDeltaE) offRaw[i] = 1;
    else { shareCount[idx]++; brandPixels++; }
  }

  // 3) tira ruído: só vale se pelo menos 4 dos 9 pixels da vizinhança também estão fora
  const off = new Uint8Array(n);
  let offCount = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!offRaw[i]) continue;
      let c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          c += offRaw[yy * width + xx];
        }
      }
      if (c >= 4) { off[i] = 1; offCount++; }
    }
  }

  // 4) overlay, versão corrigida e agrupamento das cores fora da paleta
  const overlay = new Uint8ClampedArray(n * 4);
  const snapped = new Uint8ClampedArray(src);
  const bins = new Map<number, { n: number; r: number; g: number; b: number }>();

  for (let i = 0; i < n; i++) {
    if (!off[i]) continue;
    const r = src[i * 4], g = src[i * 4 + 1], b = src[i * 4 + 2];
    overlay[i * 4] = 255; overlay[i * 4 + 1] = 46; overlay[i * 4 + 2] = 147; overlay[i * 4 + 3] = 205;

    const tk = tokens[nearestOf(r, g, b).idx].rgb;
    snapped[i * 4] = tk[0]; snapped[i * 4 + 1] = tk[1]; snapped[i * 4 + 2] = tk[2]; snapped[i * 4 + 3] = 255;

    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const bin = bins.get(key);
    if (bin) { bin.n++; bin.r += r; bin.g += g; bin.b += b; }
    else bins.set(key, { n: 1, r, g, b });
  }

  type G = { n: number; r: number; g: number; b: number; lab: Lab };
  const merged: G[] = [];
  for (const bin of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const lab = srgbToLab(bin.r / bin.n, bin.g / bin.n, bin.b / bin.n);
    const host = merged.find((g) => deltaE(g.lab, lab) < 8);
    if (host) {
      host.n += bin.n; host.r += bin.r; host.g += bin.g; host.b += bin.b;
      host.lab = srgbToLab(host.r / host.n, host.g / host.n, host.b / host.n);
    } else {
      merged.push({ n: bin.n, r: bin.r, g: bin.g, b: bin.b, lab });
    }
  }

  const groups: DeviationGroup[] = merged
    .map((g) => {
      const r = g.r / g.n, gg = g.g / g.n, b = g.b / g.n;
      const { idx, d } = nearestOf(Math.round(r), Math.round(gg), Math.round(b));
      const token = tokens[idx];
      return {
        hex: toHex(r, gg, b),
        percent: evaluable > 0 ? (g.n / evaluable) * 100 : 0,
        nearestHex: toHex(token.rgb[0], token.rgb[1], token.rgb[2]),
        nearestName: token.c.name,
        deltaE: Math.round(d * 10) / 10
      };
    })
    .filter((g) => g.percent >= 0.3)
    .sort((a, b) => b.percent - a.percent)
    .slice(0, 6);

  // 5) proporção: quanto cada token ocupa (da peça e da área que está na paleta)
  const tokenShares: TokenShareRaw[] = tokens.map((t, i) => ({
    hex: toHex(t.rgb[0], t.rgb[1], t.rgb[2]),
    name: t.c.name,
    expectedShare: t.c.expectedShare,
    percentOfPiece: evaluable > 0 ? (shareCount[i] / evaluable) * 100 : 0,
    percentOfBrandArea: brandPixels > 0 ? (shareCount[i] / brandPixels) * 100 : 0
  }));

  // 6) contraste nas bordas entre duas cores oficiais diferentes
  const tokenAt = (i: number): number | null => {
    if (skip[i] === 1) return null;
    const { idx, d } = nearestOf(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]);
    return d <= toleranceDeltaE ? idx : null;
  };
  const stableTokenAt = (i: number): number | null => (skip[i] === 0 ? tokenAt(i) : null);

  const pairCounts = new Map<number, number>();
  let tokenEdgeCount = 0;
  const count = (a: number | null, b: number | null) => {
    if (a === null || b === null || a === b) return false;
    const key = Math.min(a, b) * 256 + Math.max(a, b);
    pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
    tokenEdgeCount++;
    return true;
  };

  for (const { i, j, step } of crossings) {
    // 1º: os próprios pixels da borda (arte chapada, sem antialiasing)
    if (count(tokenAt(i), tokenAt(j))) continue;
    // 2º: duas posições de cada lado, passando da faixa de antialiasing
    const iBefore = i - 2 * step;
    const jAfter = j + 2 * step;
    const sameLine = (a: number, b: number) => (step === 1 ? Math.floor(a / width) === Math.floor(b / width) : true);
    if (iBefore >= 0 && jAfter < n && sameLine(iBefore, i) && sameLine(j, jAfter)) {
      count(stableTokenAt(iBefore), stableTokenAt(jAfter));
    }
  }

  const edgePairs: EdgePairRaw[] = [...pairCounts.entries()]
    .map(([key, c]) => {
      const a = tokens[Math.floor(key / 256)];
      const b = tokens[key % 256];
      const ratio = wcagRatio(a.rgb, b.rgb);
      return {
        aHex: toHex(a.rgb[0], a.rgb[1], a.rgb[2]),
        aName: a.c.name,
        bHex: toHex(b.rgb[0], b.rgb[1], b.rgb[2]),
        bName: b.c.name,
        ratio: Math.round(ratio * 100) / 100,
        percent: (c / tokenEdgeCount) * 100,
        low: ratio < minWcag
      };
    })
    .sort((x, y) => y.percent - x.percent)
    .slice(0, 8);

  const lowContrastEdgePercent =
    tokenEdgeCount >= MIN_TOKEN_EDGES
      ? [...pairCounts.entries()].reduce((sum, [key, c]) => {
          const a = tokens[Math.floor(key / 256)];
          const b = tokens[key % 256];
          return wcagRatio(a.rgb, b.rgb) < minWcag ? sum + (c / tokenEdgeCount) * 100 : sum;
        }, 0)
      : null;

  return {
    width,
    height,
    overlay,
    snapped,
    offPercent: evaluable > 0 ? (offCount / evaluable) * 100 : 0,
    evaluablePixels: evaluable,
    groups,
    tokenShares,
    brandAreaPercent: evaluable > 0 ? (brandPixels / evaluable) * 100 : 0,
    edgePairs,
    tokenEdgeCount,
    lowContrastEdgePercent
  };
}

export function analyzeDeviation(
  img: HTMLImageElement,
  palette: PaletteColor[],
  toleranceDeltaE: number,
  maxDim = 640,
  minWcag = 4.5
): DeviationAnalysis | null {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return null;

  const scale = Math.min(1, maxDim / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * scale));
  const h = Math.max(1, Math.round(ih * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, w, h);

  const { data } = ctx.getImageData(0, 0, w, h);
  return analyzePixels(data, w, h, palette, toleranceDeltaE, minWcag);
}
