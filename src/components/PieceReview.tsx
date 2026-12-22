import { useState } from 'react';
import type { BrandRules, StyleGuide } from '../types';

interface Review {
  summary: string;
  findings: { area: string; status: string; finding: string; rule: string; suggestion: string; box: number[] }[];
  detectedText: string;
  rewrite: string;
}

// Guarda o parecer por guia e por imagem, para não pagar duas vezes ao trocar de peça
const cache = new WeakMap<object, Map<string, Review>>();

async function toJpeg(src: string): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale);
  c.height = Math.round(img.height * scale);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88).split(',')[1];
}

const TONE: Record<string, [string, string]> = {
  ok: ['Ok', 'bg-pass-bg text-pass'],
  ajustar: ['Ajustar', 'bg-fail-bg text-fail'],
  verificar: ['Verificar', 'bg-warn-bg text-warn']
};

interface Props {
  src: string;
  rules: BrandRules;
  guide?: StyleGuide;
}

export default function PieceReview({ src, rules, guide }: Props) {
  const owner: object = guide ?? rules;
  const [, refresh] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const review = cache.get(owner)?.get(src);

  const run = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/review-piece', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: await toJpeg(src), guide: { rules, styleGuide: guide } })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.findings) {
        throw new Error([data?.error ?? `Falha na análise (HTTP ${res.status}).`, data?.detail].filter(Boolean).join(' '));
      }
      const map = cache.get(owner) ?? new Map<string, Review>();
      cache.set(owner, map.set(src, data));
      refresh((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <section aria-label="Parecer de IA" className="mt-6 border-t border-line pt-4">
      {!review && (
        <button type="button" onClick={run} disabled={loading} className="bg-ink text-paper rounded-md px-4 py-2 text-[13px] font-medium disabled:opacity-60">
          {loading ? 'Analisando…' : 'Analisar com IA'}
        </button>
      )}
      <p role="alert" className="text-[13px] text-fail mt-2">{error}</p>
      {!guide && !review && (
        <p className="text-[12px] text-faint">Sem style guide: leia o manual com IA para um parecer mais completo.</p>
      )}
      {review && (
        <div className="grid gap-4">
          <div>
            <h4 className="text-[16px] font-medium">Parecer de IA</h4>
            <p className="text-[13.5px] text-mute">{review.summary}</p>
            <p className="text-[12px] text-faint">Não altera a nota. Confira antes de aplicar.</p>
          </div>
          <div className="relative self-start justify-self-center">
            <img src={src} alt="" className="block max-h-[360px] max-w-full" />
            {review.findings.map((f, i) => {
              if (f.box?.length !== 4 || f.status === 'ok') return null;
              const [y0, x0, y1, x1] = f.box.map((v) => v / 10);
              return (
                <span key={i} className="absolute border-2 border-flag" style={{ top: `${y0}%`, left: `${x0}%`, width: `${x1 - x0}%`, height: `${y1 - y0}%` }}>
                  <b className="absolute -top-2 -left-2 w-5 h-5 rounded-full bg-flag text-white text-[11px] flex items-center justify-center">{i + 1}</b>
                </span>
              );
            })}
          </div>
          <ol className="grid gap-2">
            {review.findings.map((f, i) => {
              const [label, cls] = TONE[f.status] ?? TONE.verificar;
              return (
                <li key={i} className="border border-line rounded-lg bg-paper p-3 text-[13px]">
                  <span className={`rounded px-1.5 py-0.5 text-[11.5px] font-medium ${cls}`}>{label}</span>{' '}
                  <b className="font-medium">{i + 1}. {f.area}</b>
                  <p className="mt-1">{f.finding}</p>
                  {f.suggestion && <p className="text-mute">Sugestão: {f.suggestion}</p>}
                  {f.rule && <p className="text-faint">Regra: {f.rule}</p>}
                </li>
              );
            })}
          </ol>
          {review.rewrite && (
            <div className="text-[13px] border border-line rounded-lg p-3">
              <p className="text-faint">Texto lido: {review.detectedText}</p>
              <p className="mt-1">No tom da marca: {review.rewrite}</p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
