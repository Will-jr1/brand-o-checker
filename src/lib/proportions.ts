/** Faixa permitida a partir de um texto como "50%", "15-30%" ou "~30%". */
export interface ShareRange {
  min: number;
  max: number;
  label: string;
}

/** Quando o manual dá um número só (ex.: 50%), aceitamos essa margem, em pontos percentuais. */
export const SINGLE_VALUE_TOLERANCE = 10;

export function parseShare(text: string | undefined): ShareRange | null {
  const t = (text ?? '').replace(/[–—]/g, '-').replace(',', '.').trim();
  const m = /^~?\s*(\d{1,3}(?:\.\d+)?)\s*(?:-\s*(\d{1,3}(?:\.\d+)?))?\s*%$/.exec(t);
  if (!m) return null;
  const a = Number(m[1]);
  const b = m[2] !== undefined ? Number(m[2]) : undefined;
  if (a > 100 || (b !== undefined && (b > 100 || b < a))) return null;
  if (b !== undefined) return { min: a, max: b, label: `${a}–${b}%` };
  return {
    min: Math.max(0, a - SINGLE_VALUE_TOLERANCE),
    max: Math.min(100, a + SINGLE_VALUE_TOLERANCE),
    label: `${a}% (±${SINGLE_VALUE_TOLERANCE})`
  };
}

const strip = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

const STOP = new Set(['cor', 'cores', 'de', 'do', 'da', 'dos', 'das', 'em', 'e', 'com', 'para', 'por', 'uso', 'area']);

const wordsOf = (s: string) =>
  strip(s)
    .replace(/#[0-9a-f]{3,6}\b/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));

/**
 * Lê frases como "50% verde, 35% creme e 15% lavanda" (ou "verde (50%)") e liga cada
 * percentual à cor da paleta cujo nome contém a palavra. Palavra ambígua = ignorada.
 */
export function parseProportionText(
  text: string,
  palette: { name: string; hex: string }[]
): Map<string, string> {
  const out = new Map<string, string>();
  const clean = text.replace(/,/g, '.').replace(/\.(?=\s|$)/g, ' ');

  const pairs: { pct: number; word: string }[] = [];
  for (const m of clean.matchAll(/(\d{1,3}(?:\.\d+)?)\s*%\s*(?:d[aeo]s?\s+|em\s+)?([A-Za-zÀ-ÿ]{3,})/g)) {
    pairs.push({ pct: Number(m[1]), word: m[2] });
  }
  for (const m of clean.matchAll(/([A-Za-zÀ-ÿ]{3,})\s*[:(]\s*(\d{1,3}(?:\.\d+)?)\s*%/g)) {
    pairs.push({ pct: Number(m[2]), word: m[1] });
  }

  for (const { pct, word } of pairs) {
    const w = strip(word);
    if (STOP.has(w) || pct > 100) continue;
    const hits = palette.filter((c) => wordsOf(c.name).includes(w));
    if (hits.length === 1 && !out.has(hits[0].hex)) out.set(hits[0].hex, `${pct}%`);
  }
  return out;
}

/** "contraste AA" -> 4.5, "AAA" -> 7. Sem nível explícito: null. */
export function parseWcagMin(text: string): number | null {
  if (/\bAAA\b/.test(text)) return 7;
  if (/\bAA\b/.test(text)) return 4.5;
  return null;
}
