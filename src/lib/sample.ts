import type { BrandRules } from '../types';

export interface SamplePiece {
  name: string;
  dataUrl: string;
  sizeKb: number;
}

export interface Sample {
  rules: BrandRules;
  pieces: SamplePiece[];
}

const W = 1080;
const H = 1350;

const GREEN = '#0B3D2E';
const CREAM = '#F3EBDD';
const LAVENDER = '#BFB2F3';
/** fora da paleta de propósito */
const OFF_ORANGE = '#FF6B2C';
const OFF_GREEN = '#2F7F5F';

const RULES: BrandRules = {
  brand: 'Aura (exemplo)',
  palette: {
    toleranceDeltaE: 8,
    colors: [
      { name: 'Verde Floresta', hex: GREEN, role: 'Principal', expectedShare: '50%' },
      { name: 'Creme', hex: CREAM, role: 'Neutra', expectedShare: '35%' },
      { name: 'Lavanda', hex: LAVENDER, role: 'Destaque', expectedShare: '15%' }
    ]
  },
  typography: { primaryFont: 'Inter Tight', secondaryFont: 'JetBrains Mono', minHierarchyRatio: 2 },
  contrast: { minWcagRatio: 4.5 },
  artDirection: {
    style: 'Composição em faixas chapadas, sem degradês nem sombras.',
    toneOfVoice: 'Direto, técnico e acolhedor.'
  }
};

function makeCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível neste navegador.');
  return { canvas, ctx };
}

const band = (ctx: CanvasRenderingContext2D, color: string, y: number, h: number) => {
  ctx.fillStyle = color;
  ctx.fillRect(0, y, W, h);
};

const disc = (ctx: CanvasRenderingContext2D, color: string, x: number, y: number, r: number) => {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
};

const label = (ctx: CanvasRenderingContext2D, text: string, color: string, x: number, y: number, size: number, weight = 600) => {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px "Inter Tight", system-ui, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(text, x, y);
};

function finish(canvas: HTMLCanvasElement, name: string): SamplePiece {
  const dataUrl = canvas.toDataURL('image/png');
  return { name, dataUrl, sizeKb: Math.max(1, Math.round((dataUrl.length * 0.75) / 1024)) };
}

/** Peça aderente: só cores oficiais, proporção próxima de 50/35/15 e contraste alto entre vizinhas. */
function approvedPiece(): SamplePiece {
  const { canvas, ctx } = makeCanvas();
  band(ctx, LAVENDER, 0, 202);
  band(ctx, GREEN, 202, 675);
  band(ctx, CREAM, 877, 473);
  disc(ctx, CREAM, 190, 380, 64);
  label(ctx, 'Aura', CREAM, 90, 640, 150);
  label(ctx, 'Cuidar do que importa.', CREAM, 90, 730, 52, 500);
  label(ctx, 'Nova coleção · 2027', GREEN, 90, 1010, 44, 500);
  return finish(canvas, 'aura-feed-aprovada.png');
}

/** Peça com desvios: laranja e verde fora do manual, e lavanda sobre creme (contraste baixo). */
function deviationsPiece(): SamplePiece {
  const { canvas, ctx } = makeCanvas();
  band(ctx, CREAM, 0, 420);
  disc(ctx, LAVENDER, 760, 210, 190);
  band(ctx, OFF_ORANGE, 420, 100);
  band(ctx, GREEN, 520, 580);
  band(ctx, OFF_GREEN, 1100, 250);
  label(ctx, 'Aura', GREEN, 90, 300, 150);
  label(ctx, 'Cuidar do que importa.', CREAM, 90, 700, 52, 500);
  label(ctx, 'Nova coleção · 2027', CREAM, 90, 1230, 44, 500);
  return finish(canvas, 'aura-feed-com-desvios.png');
}

/** Manual fictício + duas peças geradas no navegador, para ver o app inteiro funcionando sem enviar nada. */
export function buildSample(): Sample {
  return { rules: RULES, pieces: [approvedPiece(), deviationsPiece()] };
}
