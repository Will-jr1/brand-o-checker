import type { IncomingMessage, ServerResponse } from 'http';

interface Req extends IncomingMessage {
  body?: unknown;
}

interface Res extends ServerResponse {
  status: (code: number) => Res;
  json: (data: unknown) => void;
}

const FOUNDATION_LINK_REGEX =
  /(color|cor|cores|palette|paleta|typo|tipografia|font|fonte|token|foundation|fundac|brand|marca|style|estilo|guideline|contrast)/i;

const DOC_SITE_NOISE_HEX = new Set([
  '#FFFFFF',
  '#000000',
  '#F8FAFC',
  '#F1F5F9',
  '#E2E8F0',
  '#CBD5E1',
  '#94A3B8',
  '#64748B',
  '#475569',
  '#334155',
  '#1E293B',
  '#0F172A',
  '#FAFAFA',
  '#F5F5F5',
  '#E5E5E5',
  '#D4D4D4',
  '#A3A3A3',
  '#737373',
  '#525252',
  '#404040',
  '#262626',
  '#171717'
]);

function isSafePublicUrl(raw: string): URL | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.startsWith('192.168.') ||
      host.startsWith('10.')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function unique<T>(items: T[]): T[] {
  return Array.from(new Set(items));
}

function rgbToHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractInternalFoundationLinks(html: string, baseUrl: URL): string[] {
  const links: string[] = [];
  const hrefRegex = /href=["']([^"'#]+)["']/gi;
  let match: RegExpExecArray | null;

  while ((match = hrefRegex.exec(html)) !== null) {
    const href = match[1].trim();
    if (!href || href.startsWith('mailto:') || href.startsWith('javascript:')) continue;
    try {
      const resolved = new URL(href, baseUrl);
      if (resolved.origin !== baseUrl.origin) continue;
      if (/\.(png|jpg|jpeg|webp|svg|gif|pdf|zip|woff2?|ttf|ico)$/i.test(resolved.pathname)) {
        continue;
      }
      if (FOUNDATION_LINK_REGEX.test(resolved.pathname + resolved.search)) {
        resolved.hash = '';
        links.push(resolved.toString());
      }
    } catch {
      // ignora URLs malformadas
    }
  }

  return unique(links).filter((u) => u !== baseUrl.toString()).slice(0, 3);
}

async function fetchWithTimeout(url: string, timeoutMs = 4500): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Brand-o-checker-Bot/1.0 (+DesignSystemAudit)',
        Accept: 'text/html,application/json,text/css,text/plain;q=0.9,*/*;q=0.8'
      }
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ao acessar ${url}`);
    }
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseDesignSystemSources(
  pages: { url: string; content: string }[],
  rootUrl: URL
) {
  const combinedRaw = pages.map((p) => p.content).join('\n');
  const combinedText = pages.map((p) => stripHtmlToText(p.content)).join('\n');

  // 1. Título / Nome do Design System
  const titleMatch = pages[0]?.content.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawTitle = titleMatch?.[1]?.replace(/\s+/g, ' ').trim() || '';
  const brand =
    rawTitle
      .split(/[|\-–—]/)[0]
      ?.replace(/\b(design system|brandbook|guidelines|docs|documentation|home)\b/gi, '')
      .trim() || rootUrl.hostname.replace(/^www\./, '');

  // 2. CSS Custom Properties (--color-*, --brand-*, etc.)
  const cssVarColors: { name: string; hex: string }[] = [];
  const cssVarRegex = /--([a-zA-Z0-9_-]*(?:color|brand|primary|secondary|accent|surface|bg|text|neutral)[a-zA-Z0-9_-]*)\s*:\s*(#[0-9A-Fa-f]{6}|#[0-9A-Fa-f]{3})\b/gi;
  for (const m of combinedRaw.matchAll(cssVarRegex)) {
    let hex = m[2].toUpperCase();
    if (hex.length === 4) {
      hex = '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3];
    }
    cssVarColors.push({ name: m[1], hex });
  }

  // 3. Códigos HEX visíveis no conteúdo / blocos de documentação
  const visibleHexMatches = combinedText.match(/#[0-9A-Fa-f]{6}\b/g) || [];
  const rgbMatches = combinedText.matchAll(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/gi);
  const rgbHexes: string[] = [];
  for (const m of rgbMatches) {
    rgbHexes.push(rgbToHex(Number(m[1]), Number(m[2]), Number(m[3])));
  }

  const prioritizedHexes = unique([
    ...cssVarColors.map((c) => c.hex),
    ...visibleHexMatches.map((h) => h.toUpperCase()),
    ...rgbHexes
  ]);

  const filteredHexes = prioritizedHexes.filter(
    (hex) => !DOC_SITE_NOISE_HEX.has(hex) || prioritizedHexes.length <= 4
  );

  const paletteColors = filteredHexes.slice(0, 12).map((hex, idx) => {
    const varMatch = cssVarColors.find((v) => v.hex === hex);
    return {
      name: varMatch ? `${varMatch.name} (${hex})` : `Token ${idx + 1} (${hex})`,
      hex,
      role: idx < 4 ? 'Principal' : 'Secundária',
      expectedShare: idx === 0 ? '50%' : idx === 1 ? '35%' : '15%'
    };
  });

  // 4. Famílias tipográficas
  const fontCandidates: string[] = [];
  const fontVarRegex = /--[a-zA-Z0-9_-]*font[a-zA-Z0-9_-]*\s*:\s*['"]?([A-Za-z0-9\s-]+)['"]?/gi;
  for (const m of combinedRaw.matchAll(fontVarRegex)) {
    const clean = m[1].split(',')[0].replace(/['"]/g, '').trim();
    if (clean && !/^(sans-serif|serif|monospace|inherit|system-ui)$/i.test(clean)) {
      fontCandidates.push(clean);
    }
  }

  const fontFamilyRegex = /font-family\s*:\s*['"]?([A-Za-z0-9\s-]+)['"]?/gi;
  for (const m of combinedText.matchAll(fontFamilyRegex)) {
    const clean = m[1].split(',')[0].replace(/['"]/g, '').trim();
    if (clean && !/^(sans-serif|serif|monospace|inherit|system-ui)$/i.test(clean)) {
      fontCandidates.push(clean);
    }
  }

  const fonts = unique(fontCandidates).slice(0, 4);

  // 5. Escalas em px / rem / pt documentadas
  const scaleMatches = combinedText.match(/\b\d{1,3}(?:\.\d+)?\s*(?:px|rem|pt)\b/gi) || [];
  const scales = unique(scaleMatches.map((s) => s.toLowerCase())).slice(0, 10);

  const warnings: string[] = [
    `Páginas lidas (${pages.length}): ${pages.map((p) => new URL(p.url).pathname || '/').join(', ')}.`
  ];

  if (paletteColors.length === 0) {
    warnings.push(
      'Nenhuma cor explícita foi encontrada no HTML estático. Se este Design System for SPA/Storybook dinâmico, cole a URL direta da página de Cores/Tokens ou exporte o JSON.'
    );
  }
  if (fonts.length === 0) {
    warnings.push('Nenhuma font-family explícita detectada; confira o campo de tipografia no JSON.');
  }

  return {
    rules: {
      brand,
      palette: {
        toleranceDeltaE: 14,
        colors: paletteColors
      },
      typography: {
        primaryFont: fonts[0] || '',
        secondaryFont: fonts[1] || '',
        minHierarchyRatio: 2.0,
        forbiddenStyles: []
      },
      logo: {
        clearspaceModule: '1.5x',
        minMarginPercent: 6,
        allowedBackgrounds: paletteColors.slice(0, 4).map((c) => c.hex)
      },
      contrast: {
        minWcagRatio: 4.5
      },
      artDirection: {
        style: [
          `Extraído de ${rootUrl.toString()}`,
          scales.length > 0 ? `Escalas detectadas: ${scales.join(', ')}` : ''
        ]
          .filter(Boolean)
          .join(' · '),
        toneOfVoice: 'Validação de aderência cromática e contraste contra tokens públicos do Design System.'
      }
    },
    warnings
  };
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido. Use POST.' });
    return;
  }

  let bodyObj: { url?: string } = {};
  if (typeof req.body === 'string') {
    try {
      bodyObj = JSON.parse(req.body);
    } catch {
      bodyObj = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    bodyObj = req.body as { url?: string };
  }

  const parsedUrl = isSafePublicUrl(String(bodyObj.url || ''));
  if (!parsedUrl) {
    res.status(400).json({ error: 'URL inválida. Informe um endereço público http:// ou https://.' });
    return;
  }

  try {
    const rootContent = await fetchWithTimeout(parsedUrl.toString(), 5000);
    const pages: { url: string; content: string }[] = [
      { url: parsedUrl.toString(), content: rootContent }
    ];

    // Se for HTML, descobre até 3 subpáginas de fundações/cores/tipografia no mesmo domínio
    if (/<html/i.test(rootContent)) {
      const subLinks = extractInternalFoundationLinks(rootContent, parsedUrl);
      const subResults = await Promise.allSettled(
        subLinks.map(async (link) => ({
          url: link,
          content: await fetchWithTimeout(link, 4000)
        }))
      );
      for (const r of subResults) {
        if (r.status === 'fulfilled') {
          pages.push(r.value);
        }
      }
    }

    const result = parseDesignSystemSources(pages, parsedUrl);
    res.status(200).json(result);
  } catch (err) {
    res.status(502).json({
      error: 'Não foi possível ler a URL do Design System.',
      detail: err instanceof Error ? err.message : String(err)
    });
  }
}