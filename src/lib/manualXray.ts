import type { Line } from './pdfText';
import type { ColorBlock } from './colorBlocks';

export type RuleTopic = 'cor' | 'contraste' | 'logo' | 'tipografia' | 'tom' | 'imagem' | 'outro';
export type RuleKind = 'nao' | 'sempre' | 'medida';

export interface XrayRule {
  id: string;
  page: number;
  text: string;
  box: { x: number; y: number; w: number; h: number };
  kind: RuleKind;
  topic: RuleTopic;
  /** true quando o motor de score de hoje já cobre esse tipo de regra (aderência à paleta e contraste; proporção ainda não) */
  inScore: boolean;
}

export interface ManualXray {
  fileName: string;
  numPages: number;
  pagesWithText: number;
  colors: ColorBlock[];
  fonts: { name: string; chars: number }[];
  /** tamanhos de fonte (pt) mais usados, em ordem crescente */
  sizes: number[];
  pantones: string[];
  rules: XrayRule[];
  /** o que o app NÃO conseguiu ler, para ser transparente */
  notRead: string[];
}

interface Paragraph {
  text: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

// Junta linhas da mesma coluna que se continuam (texto corrido quebrado em várias linhas).
export function buildParagraphs(lines: Line[]): Paragraph[] {
  const out: Paragraph[] = [];
  const pages = [...new Set(lines.map((l) => l.page))];

  for (const page of pages) {
    const cols = new Map<number, Line[]>();
    for (const l of lines.filter((l) => l.page === page)) {
      const key = Math.round(l.x / 6);
      const arr = cols.get(key);
      if (arr) arr.push(l);
      else cols.set(key, [l]);
    }
    for (const col of cols.values()) {
      col.sort((a, b) => b.y - a.y);
      let cur: Line[] = [];
      const flush = () => {
        if (!cur.length) return;
        const first = cur[0];
        out.push({
          text: cur.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim(),
          page,
          x: first.x,
          y: first.y,
          w: Math.max(...cur.map((l) => l.w)),
          h: first.h
        });
        cur = [];
      };
      for (const l of col) {
        const prev = cur[cur.length - 1];
        if (prev && (prev.y - l.y > Math.max(prev.h, l.h) * 1.9 || Math.abs(prev.h - l.h) > prev.h * 0.35)) flush();
        cur.push(l);
      }
      flush();
    }
  }
  return out;
}

const RE_NAO = /^(não|nunca|jamais|evite|proibido)\b|\b(não\s+(use|usar|utilize|utilizar|altere|alterar|distorça|aplique|aplicar|substitua|combine|deve|devem|pode|podem|cabe|faça|fazer|modifique|rotacione|esprema|estique)|nunca|jamais|proibid[oa])\b/i;
const RE_SEMPRE = /^(sempre|use|utilize|mantenha|aplique|respeite|garanta|priorize|prefira)\b|\b(deve|devem|obrigatóri[oa]|é recomendado|recomendamos)\b/i;
const RE_MEDIDA = /\b\d+(?:[.,]\d+)?\s*(?:px|pt|mm|cm|%|x\b|vezes)|\b(?:mínim[oa]|máxim[oa]|proporção|margem|respiro|área de proteção|redução)\b[^.]{0,40}\d/i;

function topicOf(t: string): RuleTopic {
  if (/contraste|wcag|\bAAA?\b|legibilidade|acessibilidade/i.test(t)) return 'contraste';
  if (/logo|logotipo|símbolo|assinatura|marca d['’]água|área de proteção|redução/i.test(t)) return 'logo';
  if (/fonte|tipografia|tipográfic|corpo de texto|título|negrito|itálico|caixa alta|\bpt\b/i.test(t)) return 'tipografia';
  if (/\bcor\b|\bcores\b|paleta|cromátic|hex|rgb|pantone|cmyk|tom de verde|degradê|gradiente/i.test(t)) return 'cor';
  if (/foto|imag(?:em|ens)|ilustra|ícone|iconografia|fotografia|enquadramento/i.test(t)) return 'imagem';
  if (/tom de voz|vocabulário|linguagem|texto|palavra|fal[ae]|escrev|copy/i.test(t)) return 'tom';
  return 'outro';
}

const isHeading = (t: string) => t.length < 40 && t === t.toUpperCase() && !/\d/.test(t);

export function mineRules(lines: Line[], limit = 60): XrayRule[] {
  const rules: XrayRule[] = [];
  const seen = new Set<string>();

  for (const p of buildParagraphs(lines)) {
    const sentences = p.text.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ú"“])/);
    for (const raw of sentences) {
      const text = raw.trim();
      if (text.length < 14 || text.length > 240 || isHeading(text)) continue;
      // códigos de cor soltos não são regras
      if (/^(hex|rgb|cmyk|pantone)\b/i.test(text)) continue;

      const kind: RuleKind | null = RE_NAO.test(text) ? 'nao' : RE_MEDIDA.test(text) ? 'medida' : RE_SEMPRE.test(text) ? 'sempre' : null;
      if (!kind) continue;

      const key = text.toLowerCase().replace(/\s+/g, ' ');
      if (seen.has(key)) continue;
      seen.add(key);

      const topic = topicOf(text);
      rules.push({
        id: `r${rules.length + 1}`,
        page: p.page,
        text,
        box: { x: p.x, y: p.y, w: p.w, h: p.h },
        kind,
        topic,
        inScore: topic === 'contraste' || (topic === 'cor' && kind !== 'medida')
      });
      if (rules.length >= limit) return rules;
    }
  }
  return rules;
}
