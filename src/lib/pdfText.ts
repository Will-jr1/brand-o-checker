import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface Run {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fontId: string;
  page: number;
}

export interface Line {
  text: string;
  x: number;
  y: number;
  /** largura da célula, em unidades do PDF */
  w: number;
  h: number;
  page: number;
}

export interface PdfReadResult {
  runs: Run[];
  lines: Line[];
  pageRunCount: number[];
  numPages: number;
  /** Fontes reais do PDF (BaseFont limpo) com o total de caracteres, ordenadas por uso. */
  fonts: { name: string; chars: number }[];
  /** Tamanhos de fonte (pt, arredondados) mais usados, com o total de caracteres. */
  sizes: { size: number; chars: number }[];
}

// "ABCDEF+SpaceGrotesk-Bold" -> "Space Grotesk"
export function cleanFontName(raw: string): string {
  const noSubset = raw.replace(/^[A-Z]{6}\+/, '');
  const family = noSubset.split(/[-,]/)[0];
  return family
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Agrupa runs na mesma linha e quebra em "células" quando há um vão grande (colunas de swatches).
export function buildLines(runs: Run[]): Line[] {
  const out: Line[] = [];
  const pages = [...new Set(runs.map((r) => r.page))];

  for (const page of pages) {
    const rs = runs.filter((r) => r.page === page).sort((a, b) => b.y - a.y);
    const rows: Run[][] = [];
    for (const r of rs) {
      const row = rows.find((g) => Math.abs(g[0].y - r.y) <= Math.max(g[0].h, r.h) * 0.5);
      if (row) row.push(r);
      else rows.push([r]);
    }

    for (const row of rows) {
      row.sort((a, b) => a.x - b.x);
      let cell: Run[] = [row[0]];

      const flush = () => {
        let text = '';
        cell.forEach((r, i) => {
          if (i > 0) {
            const prev = cell[i - 1];
            const gap = r.x - (prev.x + prev.w);
            // sem vão relevante = continuação do mesmo token (ex.: "#0" + "C3" + "B2E")
            if (gap > r.h * 0.2) text += ' ';
          }
          text += r.str;
        });
        const clean = text.replace(/\s+/g, ' ').trim();
        const last = cell[cell.length - 1];
        if (clean) out.push({ text: clean, x: cell[0].x, y: cell[0].y, w: Math.max(0, last.x + last.w - cell[0].x), h: cell[0].h, page });
      };

      for (let i = 1; i < row.length; i++) {
        const gap = row[i].x - (row[i - 1].x + row[i - 1].w);
        if (gap > Math.max(row[i].h * 1.2, 8)) {
          flush();
          cell = [row[i]];
        } else {
          cell.push(row[i]);
        }
      }
      flush();
    }
  }
  return out;
}

export async function readPdf(
  file: File,
  onProgress?: (done: number, total: number) => void
): Promise<PdfReadResult> {
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjs.getDocument({ data, fontExtraProperties: true }).promise;

  const runs: Run[] = [];
  const pageRunCount: number[] = [];
  const fontChars = new Map<string, number>();
  const sizeChars = new Map<number, number>();

  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();

    const pageFontIds = new Set<string>();
    let n = 0;
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const [, , c, d, e, f] = it.transform as number[];
      const h = it.height || Math.hypot(c, d);
      runs.push({ str: it.str, x: e, y: f, w: it.width, h, fontId: it.fontName, page: p });
      pageFontIds.add(it.fontName);
      n++;

      const chars = it.str.trim().length;
      const size = Math.round(h);
      if (size > 0) sizeChars.set(size, (sizeChars.get(size) ?? 0) + chars);
    }
    pageRunCount.push(n);

    // Nomes reais das fontes (só ficam disponíveis depois do operator list da página)
    if (pageFontIds.size > 0) {
      try {
        await page.getOperatorList();
        const perFont = new Map<string, number>();
        for (const r of runs) {
          if (r.page === p) perFont.set(r.fontId, (perFont.get(r.fontId) ?? 0) + r.str.trim().length);
        }
        for (const [fontId, chars] of perFont) {
          if (!page.commonObjs.has(fontId)) continue;
          const obj = page.commonObjs.get(fontId) as { name?: string } | undefined;
          const name = obj?.name ? cleanFontName(obj.name) : '';
          if (name.length >= 2) fontChars.set(name, (fontChars.get(name) ?? 0) + chars);
        }
      } catch {
        // sem nome real da fonte: segue só com o texto
      }
    }

    onProgress?.(p, doc.numPages);
  }

  const lines = buildLines(runs);
  const fonts = [...fontChars.entries()].map(([name, chars]) => ({ name, chars })).sort((a, b) => b.chars - a.chars);
  const sizes = [...sizeChars.entries()].map(([size, chars]) => ({ size, chars })).sort((a, b) => b.chars - a.chars);

  return { runs, lines, pageRunCount, numPages: doc.numPages, fonts, sizes };
}


// ---------------------------------------------------------------------------
// Prévia de página (com destaque) para o Raio-X do manual
// ---------------------------------------------------------------------------

export interface PageBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const docCache = new WeakMap<File, Promise<pdfjs.PDFDocumentProxy>>();

function getDoc(file: File): Promise<pdfjs.PDFDocumentProxy> {
  let p = docCache.get(file);
  if (!p) {
    p = file.arrayBuffer().then((buf) => pdfjs.getDocument({ data: new Uint8Array(buf) }).promise);
    docCache.set(file, p);
  }
  return p;
}

/**
 * Renderiza uma página num canvas novo (fora da tela) e desenha um retângulo de destaque
 * ao redor de `highlight` (coordenadas do PDF). Devolve o canvas pronto.
 */
export async function renderPagePreview(
  file: File,
  pageNumber: number,
  targetWidth: number,
  highlight?: PageBox
): Promise<HTMLCanvasElement> {
  const doc = await getDoc(file);
  const page = await doc.getPage(pageNumber);
  const base = page.getViewport({ scale: 1 });
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: (targetWidth / base.width) * dpr });

  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas indisponível.');

  await page.render({ canvasContext: ctx, canvas, viewport }).promise;

  if (highlight) {
    const [x1, y1] = viewport.convertToViewportPoint(highlight.x - 6, highlight.y - highlight.h * 0.35) as number[];
    const [x2, y2] = viewport.convertToViewportPoint(highlight.x + highlight.w + 6, highlight.y + highlight.h * 1.2) as number[];
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1);
    const rh = Math.abs(y2 - y1);
    ctx.save();
    ctx.fillStyle = 'rgba(255, 46, 147, 0.18)';
    ctx.strokeStyle = '#FF2E93';
    ctx.lineWidth = 2.5 * dpr;
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, 6 * dpr);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  return canvas;
}
