import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import type { PaletteColor } from '../types';
import { analyzeDeviation } from '../lib/deviation';
import type { DeviationAnalysis } from '../lib/deviation';

type Mode = 'original' | 'desvios' | 'comparar';

interface DeviationViewerProps {
  src: string;
  alt: string;
  palette: PaletteColor[];
  toleranceDeltaE: number;
  /** pins/anotações que ficam por cima da peça no modo "Original" */
  children?: ReactNode;
}

const MODES: { id: Mode; label: string }[] = [
  { id: 'original', label: 'Original' },
  { id: 'desvios', label: 'Desvios' },
  { id: 'comparar', label: 'Antes/depois' }
];

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

function toImageData(data: Uint8ClampedArray<ArrayBuffer>, w: number, h: number) {
  return new ImageData(data, w, h);
}

export default function DeviationViewer({ src, alt, palette, toleranceDeltaE, children }: DeviationViewerProps) {
  const [mode, setMode] = useState<Mode>('original');
  const [analysis, setAnalysis] = useState<DeviationAnalysis | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [split, setSplit] = useState(50);
  const [copied, setCopied] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const snappedRef = useRef<HTMLCanvasElement>(null);
  const dragging = useRef(false);

  const hasPalette = palette.some((c) => /^#?[0-9a-f]{3}([0-9a-f]{3})?$/i.test((c.hex ?? '').trim()));
  const paletteKey = JSON.stringify(palette.map((c) => [c.name, c.hex]));

  // Mede os desvios (pixels fora da paleta) sempre que a peça, a paleta ou a tolerância mudam
  useEffect(() => {
    if (!hasPalette) {
      setAnalysis(null);
      setStatus('idle');
      return;
    }
    let cancelled = false;
    setStatus('loading');
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      // deixa o navegador pintar o estado "calculando" antes do trabalho pesado
      requestAnimationFrame(() => {
        if (cancelled) return;
        try {
          const result = analyzeDeviation(img, palette, toleranceDeltaE);
          setAnalysis(result);
          setStatus(result ? 'ready' : 'error');
        } catch {
          setAnalysis(null);
          setStatus('error');
        }
      });
    };
    img.onerror = () => {
      if (!cancelled) setStatus('error');
    };
    img.src = src;
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, paletteKey, toleranceDeltaE, hasPalette]);

  const view: Mode = analysis ? mode : 'original';

  useEffect(() => {
    if (!analysis) return;
    const paint = (canvas: HTMLCanvasElement | null, data: Uint8ClampedArray<ArrayBuffer>) => {
      if (!canvas) return;
      canvas.width = analysis.width;
      canvas.height = analysis.height;
      canvas.getContext('2d')?.putImageData(toImageData(data, analysis.width, analysis.height), 0, 0);
    };
    if (view === 'desvios') paint(overlayRef.current, analysis.overlay);
    if (view === 'comparar') paint(snappedRef.current, analysis.snapped);
  }, [analysis, view]);

  const setFromPointer = (clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    setSplit(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (view !== 'comparar') return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    setFromPointer(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) setFromPointer(e.clientX);
  };
  const onPointerUp = () => {
    dragging.current = false;
  };
  const onHandleKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); setSplit((s) => Math.max(0, s - 5)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); setSplit((s) => Math.min(100, s + 5)); }
    if (e.key === 'Home') { e.preventDefault(); setSplit(0); }
    if (e.key === 'End') { e.preventDefault(); setSplit(100); }
  };

  const copyHex = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      setCopied(hex);
      window.setTimeout(() => setCopied((c) => (c === hex ? null : c)), 1400);
    } catch {
      // clipboard indisponível (http/permissão): ignora em silêncio
    }
  };

  return (
    <div>
      {hasPalette && (
        <div className="mb-3 flex items-center gap-3 flex-wrap">
          <div
            role="tablist"
            aria-label="Modo de visualização da peça"
            className="inline-flex bg-sunken rounded-md p-0.5 border border-line-strong"
          >
            {MODES.map((m) => {
              const disabled = m.id !== 'original' && !analysis;
              const selected = view === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  disabled={disabled}
                  onClick={() => setMode(m.id)}
                  className={`px-3 py-1.5 rounded text-[12.5px] font-medium transition-colors ${
                    selected ? 'bg-ink text-paper' : 'text-mute hover:text-ink'
                  } ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
          <span role="status" className="font-mono text-[11.5px]">
            {status === 'loading' && <span className="text-mute">Calculando desvios…</span>}
            {status === 'error' && <span className="text-fail">Não foi possível medir os desvios desta peça.</span>}
          </span>
        </div>
      )}

      {/* O palco tem exatamente o tamanho da imagem: pins, mapa de desvios e divisor usam as mesmas coordenadas,
          inclusive em peças verticais (stories, feed 4:5), onde a imagem não ocupa a largura toda. */}
      <div className="rounded-lg bg-sunken border border-line flex justify-center p-2">
        <div
          ref={stageRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          className={`relative inline-block max-w-full overflow-hidden rounded ${
            view === 'comparar' ? 'cursor-ew-resize touch-pan-y' : ''
          }`}
        >
          <img
            src={src}
            alt={alt}
            draggable={false}
            style={view === 'desvios' ? { filter: 'grayscale(1)', opacity: 0.35 } : undefined}
            className="block w-auto h-auto max-w-full max-h-[520px] select-none transition-[opacity,filter] duration-200"
          />

          {view === 'original' && children}

          {view === 'desvios' && (
            <canvas
              ref={overlayRef}
              role="img"
              aria-label="Mapa de pixels fora da paleta oficial"
              className="absolute inset-0 w-full h-full pointer-events-none"
            />
          )}

          {view === 'comparar' && (
            <>
              <canvas
                ref={snappedRef}
                role="img"
                aria-label="Peça com as cores fora da paleta trocadas pelo token oficial mais próximo"
                style={{ clipPath: `inset(0 0 0 ${split}%)` }}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />
              <span className="absolute top-2.5 left-2.5 bg-white/90 text-ink font-mono text-[10.5px] uppercase tracking-[0.08em] px-2 py-1 rounded pointer-events-none">
                Antes
              </span>
              <span className="absolute top-2.5 right-2.5 bg-ink text-paper font-mono text-[10.5px] uppercase tracking-[0.08em] px-2 py-1 rounded pointer-events-none">
                Depois · na paleta
              </span>
              <div
                role="slider"
                tabIndex={0}
                aria-label="Divisor antes e depois"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(split)}
                onKeyDown={onHandleKey}
                style={{ left: `${split}%` }}
                className="absolute top-0 bottom-0 -translate-x-1/2 w-6 flex items-center justify-center outline-none group"
              >
                <span className="absolute inset-y-0 w-[2px] bg-white shadow-[0_0_0_1px_rgba(10,10,10,0.35)]" />
                <span className="relative w-8 h-8 rounded-full bg-white border border-ink/30 text-ink text-[13px] flex items-center justify-center shadow group-focus-visible:ring-2 group-focus-visible:ring-ink">
                  ↔
                </span>
              </div>
            </>
          )}
        </div>
      </div>

      {analysis && (view === 'desvios' || view === 'comparar') && (
        <div className="mt-4">
          <p className="text-[14px] text-ink">
            {analysis.offPercent < 0.3 ? (
              <b className="font-medium">
                Nenhum desvio relevante: as cores da peça estão dentro da tolerância (ΔE {toleranceDeltaE}).
              </b>
            ) : (
              <>
                <b className="font-medium">{fmt(analysis.offPercent)}% da área fora da paleta</b>
                <span className="text-mute"> · tolerância ΔE {toleranceDeltaE}</span>
              </>
            )}
          </p>
          {view === 'desvios' && analysis.offPercent >= 0.3 && (
            <p className="text-[12.5px] text-mute mt-1">
              <span className="inline-block w-2.5 h-2.5 rounded-sm bg-flag align-[-1px] mr-1.5" />
              Rosa = pixels que não casam com nenhum token. O resto da peça aparece esmaecido.
            </p>
          )}

          {analysis.groups.length > 0 && (
            <ul className="list-none p-0 mt-3 grid gap-1.5">
              {analysis.groups.map((g) => (
                <li
                  key={g.hex}
                  className="flex items-center gap-2.5 bg-paper border border-line rounded-lg px-3 py-2 text-[13px]"
                >
                  <span className="w-5 h-5 rounded border border-black/15 shrink-0" style={{ backgroundColor: g.hex }} />
                  <span className="font-mono text-[12px] tabular-nums">{g.hex}</span>
                  <span aria-hidden="true" className="text-faint">→</span>
                  <span className="w-5 h-5 rounded border border-black/15 shrink-0" style={{ backgroundColor: g.nearestHex }} />
                  <span className="min-w-0 truncate">
                    <span className="font-mono text-[12px] tabular-nums">{g.nearestHex}</span>{' '}
                    <span className="text-mute">{g.nearestName}</span>
                  </span>
                  <span className="ml-auto font-mono text-[11.5px] text-mute whitespace-nowrap tabular-nums">
                    {fmt(g.percent)}% · ΔE {fmt(g.deltaE)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyHex(g.nearestHex)}
                    aria-label={`Copiar ${g.nearestHex}`}
                    className="shrink-0 w-7 h-7 rounded-md bg-white border border-line text-ink flex items-center justify-center hover:border-ink transition-colors"
                  >
                    {copied === g.nearestHex ? <Check size={14} className="text-pass" /> : <Copy size={14} />}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="text-[12px] text-faint mt-3">
            Bordas e contornos finos (antialiasing, texto fino) não entram na medição para não gerar falso desvio.
          </p>
        </div>
      )}
    </div>
  );
}
