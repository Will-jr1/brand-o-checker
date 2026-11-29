import type { PaletteColor } from '../types';

export interface DeviationGroup {
  /** cor média dos pixels fora da paleta */
  hex: string;
  /** % da área avaliada */
  percent: number;
  nearestHex: string;
  nearestName: string;
  deltaE: number;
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
}

type Lab = [number, number, number];

function srgbToLab(r: number, g: number, b: number): Lab {
  let rn = r / 255;
  let gn = g / 255;
  let bn = b / 255;
  rn = rn > 0.04045 ? Math.pow((rn + 0.055) / 1.055, 2.4) : rn / 12.92;
  gn = gn > 0.04045 ? Math.pow((gn + 0.055) / 1.055, 2.4) : gn / 12.92;
  bn = bn > 0.04045 ? Math.pow((bn + 0.055) / 1.055, 2.4) : bn / 12.92;

  const x = (rn * 0.4124 + gn * 0.3576 + bn * 0.1805) / 0.95047;
  const y = rn * 0.2126 + gn * 0.7152 + bn * 0.0722;
  const z = (rn * 0.0193 + gn * 0.1192 + bn * 0.9505) / 1.08883;

  const fx = x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116;
  const fy = y > 0.008856 ? Math.cbrt(y) : 7.787 * y + 16 / 116;
  const fz = z > 0.008856 ? Math.cbrt(z) : 7.787 * z + 16 / 116;
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

// Mesma métrica do motor de score (CIE76), para o mapa bater com o checklist.
const deltaE = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec((hex ?? '').trim());
  if (!m) return null;
  const full = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1];
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

// Diferença de soma RGB entre vizinhos a partir da qual o pixel é "borda" (antialiasing, contorno).
const EDGE_THRESHOLD = 48;
const ALPHA_MIN = 220;

export function analyzePixels(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  palette: PaletteColor[],
  toleranceDeltaE: number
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

  // 1) pixels com transparência e bordas ficam de fora
  const skip = new Uint8Array(n); // 1 = transparente, 2 = borda
  for (let i = 0; i < n; i++) if (src[i * 4 + 3] < ALPHA_MIN) skip[i] = 1;

  const diff = (i: number, j: number) =>
    Math.abs(src[i * 4] - src[j * 4]) + Math.abs(src[i * 4 + 1] - src[j * 4 + 1]) + Math.abs(src[i * 4 + 2] - src[j * 4 + 2]);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (skip[i] === 1) continue;
      if (x + 1 < width && skip[i + 1] !== 1 && diff(i, i + 1) > EDGE_THRESHOLD) { skip[i] = 2; skip[i + 1] = 2; }
      if (y + 1 < height && skip[i + width] !== 1 && diff(i, i + width) > EDGE_THRESHOLD) { skip[i] = 2; skip[i + width] = 2; }
    }
  }

  // 2) candidatos: pixels avaliáveis cujo token mais próximo está além da tolerância
  const offRaw = new Uint8Array(n);
  let evaluable = 0;
  for (let i = 0; i < n; i++) {
    if (skip[i] !== 0) continue;
    evaluable++;
    if (nearestOf(src[i * 4], src[i * 4 + 1], src[i * 4 + 2]).d > toleranceDeltaE) offRaw[i] = 1;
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
    const host = merged.find((g) => deltaE(g.lab, lab) < 12);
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

  return {
    width,
    height,
    overlay,
    snapped,
    offPercent: evaluable > 0 ? (offCount / evaluable) * 100 : 0,
    evaluablePixels: evaluable,
    groups
  };
}

export function analyzeDeviation(
  img: HTMLImageElement,
  palette: PaletteColor[],
  toleranceDeltaE: number,
  maxDim = 640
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
  return analyzePixels(data, w, h, palette, toleranceDeltaE);
}
