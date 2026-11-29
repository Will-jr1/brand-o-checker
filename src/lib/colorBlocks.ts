import type { Line } from './pdfText';

export interface ColorBlock {
  page: number;
  /** onde o código da cor está escrito na página (coordenadas do PDF) */
  box: { x: number; y: number; w: number; h: number };
  hex: string;
  name?: string;
  rgb?: [number, number, number];
  cmyk?: [number, number, number, number];
  pantone?: string;
  /** de onde veio a cor principal do bloco */
  source: 'hex' | 'rgb';
}

const RE_HEX = /#\s*([0-9a-f]{6})\b|\bhex\b\s*[:#]?\s*([0-9a-f]{6})\b/gi;
const RE_RGB =
  /\bR\s*[:=]?\s*(\d{1,3})[\s,]+G\s*[:=]?\s*(\d{1,3})[\s,]+B\s*[:=]?\s*(\d{1,3})\b|\brgb\b\s*[:(]?\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/gi;
const RE_CMYK =
  /\bC\s*[:=]?\s*(\d{1,3})[\s,]+M\s*[:=]?\s*(\d{1,3})[\s,]+Y\s*[:=]?\s*(\d{1,3})[\s,]+K\s*[:=]?\s*(\d{1,3})\b|\bcmyk\b\s*[:(]?\s*(\d{1,3})[\s,/]+(\d{1,3})[\s,/]+(\d{1,3})[\s,/]+(\d{1,3})/gi;
const RE_PANTONE = /\b(?:pantone|pms)\s*(\d{3,4}\s?[cum]?)\b/gi;
const LABELS = /^(hex|rgb|cmyk|pantone|pms|cor|cores)$/i;

const toHex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('').toUpperCase();

type Kind = 'hex' | 'rgb' | 'cmyk' | 'pantone';

interface Tok {
  kind: Kind;
  value: string | number[];
  x: number;
  y: number;
  w: number;
  h: number;
  page: number;
  used?: boolean;
}

export function findColorBlocks(lines: Line[]): ColorBlock[] {
  const toks: Tok[] = [];

  for (const l of lines) {
    const base = { x: l.x, y: l.y, w: l.w, h: l.h, page: l.page };

    for (const m of l.text.matchAll(RE_HEX)) {
      toks.push({ ...base, kind: 'hex', value: '#' + (m[1] ?? m[2]).toUpperCase() });
    }
    for (const m of l.text.matchAll(RE_RGB)) {
      const v = (m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]]).map(Number);
      if (v.every((n) => n <= 255)) toks.push({ ...base, kind: 'rgb', value: v });
    }
    for (const m of l.text.matchAll(RE_CMYK)) {
      const v = (m[1] ? [m[1], m[2], m[3], m[4]] : [m[5], m[6], m[7], m[8]]).map(Number);
      if (v.every((n) => n <= 100)) toks.push({ ...base, kind: 'cmyk', value: v });
    }
    for (const m of l.text.matchAll(RE_PANTONE)) {
      toks.push({ ...base, kind: 'pantone', value: m[1].toUpperCase() });
    }
  }

  const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
    Math.hypot(a.x - b.x, (a.y - b.y) * 1.5);

  const nearest = (from: Tok, kind: Kind) =>
    toks
      .filter((t) => t.kind === kind && !t.used && t.page === from.page && dist(t, from) < 220)
      .sort((a, b) => dist(a, from) - dist(b, from))[0];

  const rgbToHexStr = (v: string | number[]) => {
    const a = v as number[];
    return toHex(a[0], a[1], a[2]);
  };

  // Primários: HEX. RGB cujo valor ainda não tem HEX equivalente também vira primário.
  const primaries: { tok: Tok; hex: string; source: 'hex' | 'rgb' }[] = toks
    .filter((t) => t.kind === 'hex')
    .map((t) => ({ tok: t, hex: t.value as string, source: 'hex' as const }));
  const known = new Set(primaries.map((p) => p.hex));
  for (const t of toks.filter((t) => t.kind === 'rgb')) {
    const hex = rgbToHexStr(t.value);
    if (!known.has(hex)) {
      known.add(hex);
      primaries.push({ tok: t, hex, source: 'rgb' });
    }
  }

  const blocks: ColorBlock[] = [];
  const seen = new Set<string>();

  for (const p of primaries) {
    if (seen.has(p.hex)) continue;
    seen.add(p.hex);

    const rgbTok =
      toks.find((t) => t.kind === 'rgb' && t.page === p.tok.page && rgbToHexStr(t.value) === p.hex) ??
      nearest(p.tok, 'rgb');
    const cmykTok = nearest(p.tok, 'cmyk');
    if (cmykTok) cmykTok.used = true;
    const panTok = nearest(p.tok, 'pantone');
    if (panTok) panTok.used = true;

    // Nome: linha de texto próxima (acima ou na mesma linha), sem dígitos/#, que não seja rótulo
    const name = lines
      .filter(
        (l) =>
          l.page === p.tok.page &&
          !/[#\d]/.test(l.text) &&
          l.text.length >= 2 &&
          l.text.length <= 32 &&
          !LABELS.test(l.text) &&
          l.y >= p.tok.y - p.tok.h * 0.5 &&
          dist(l, p.tok) < 160
      )
      .sort((a, b) => dist(a, p.tok) - dist(b, p.tok))[0]?.text;

    blocks.push({
      page: p.tok.page,
      box: { x: p.tok.x, y: p.tok.y, w: p.tok.w, h: p.tok.h },
      hex: p.hex,
      name,
      source: p.source,
      rgb: rgbTok?.value as [number, number, number] | undefined,
      cmyk: cmykTok?.value as [number, number, number, number] | undefined,
      pantone: panTok?.value as string | undefined
    });
  }

  return blocks;
}
