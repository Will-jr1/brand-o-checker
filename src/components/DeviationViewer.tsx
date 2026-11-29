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
        <div className="mb-3 flex items-center gap-2 flex-wrap">
          <div role="tablist" aria-label="Modo de visualização da peça" className="inline-flex bg-[#F1F0E4] rounded-full p-1 gap-0.5">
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
                  className={`px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors ${
                    selected ? 'bg-[#0C3B2E] text-white' : 'text-[#0B2E25] hover:bg-white'
                  } ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
          {status === 'loading' && <span className="text-[12.5px] text-[#5B6F67]">Calculando desvios…</span>}
          {status === 'error' && <span className="text-[12.5px] text-[#8C2620]">Não foi possível medir os desvios desta peça.</span>}
        </div>
      )}

      <div
        ref={stageRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className={`relative inline-block w-full rounded-[16px] overflow-hidden bg-[#F1F0E4] ${
          view === 'comparar' ? 'cursor-ew-resize touch-pan-y' : ''
        }`}
      >
        <img
          src={src}
          alt={alt}
          draggable={false}
          style={view === 'desvios' ? { filter: 'grayscale(1)', opacity: 0.35 } : undefined}
          className="block w-full h-auto max-h-[520px] object-contain mx-auto select-none transition-[opacity,filter] duration-200"
        />

        {view === 'original' && children}

        {view === 'desvios' && (
          <canvas
            ref={overlayRef}
            role="img"
            aria-label="Mapa de pixels fora da paleta oficial"
            className="absolute inset-0 w-full h-full object-contain pointer-events-none"
          />
        )}

        {view === 'comparar' && (
          <>
            <canvas
              ref={snappedRef}
              role="img"
              aria-label="Peça com as cores fora da paleta trocadas pelo token oficial mais próximo"
              style={{ clipPath: `inset(0 0 0 ${split}%)` }}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none"
            />
            <span className="absolute top-2.5 left-2.5 bg-white/90 text-[#0B2E25] text-[11.5px] font-semibold px-2.5 py-1 rounded-full pointer-events-none">
              Antes
            </span>
            <span className="absolute top-2.5 right-2.5 bg-[#0C3B2E] text-white text-[11.5px] font-semibold px-2.5 py-1 rounded-full pointer-events-none">
              Depois (na paleta)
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
              <span className="absolute inset-y-0 w-[2px] bg-white shadow-[0_0_0_1px_rgba(11,46,37,0.35)]" />
              <span className="relative w-8 h-8 rounded-full bg-white border border-[#0B2E25]/30 text-[#0B2E25] text-[13px] flex items-center justify-center shadow group-focus-visible:ring-2 group-focus-visible:ring-[#0C3B2E]">
                ↔
              </span>
            </div>
          </>
        )}
      </div>

      {analysis && (view === 'desvios' || view === 'comparar') && (
        <div className="mt-4">
          <p className="text-[14px] text-[#0B2E25]">
            {analysis.offPercent < 0.3 ? (
              <b className="font-medium">Nenhum desvio relevante: as cores da peça estão dentro da tolerância (ΔE {toleranceDeltaE}).</b>
            ) : (
              <>
                <b className="font-medium">{fmt(analysis.offPercent)}% da área fora da paleta</b>
                <span className="text-[#5B6F67]"> · tolerância ΔE {toleranceDeltaE}</span>
              </>
            )}
          </p>
          {view === 'desvios' && analysis.offPercent >= 0.3 && (
            <p className="text-[12.5px] text-[#5B6F67] mt-1">
              <span className="inline-block w-2.5 h-2.5 rounded-sm bg-[#FF2E93] align-[-1px] mr-1.5" />
              Rosa = pixels que não casam com nenhum token. O resto da peça aparece esmaecido.
            </p>
          )}

          {analysis.groups.length > 0 && (
            <ul className="list-none p-0 mt-3 grid gap-2">
              {analysis.groups.map((g) => (
                <li key={g.hex} className="flex items-center gap-2.5 bg-[#F1F0E4] rounded-[14px] px-3 py-2 text-[13px]">
                  <span className="w-[22px] h-[22px] rounded-full border border-black/15 shrink-0" style={{ backgroundColor: g.hex }} />
                  <span className="font-mono text-[12.5px]">{g.hex}</span>
                  <span aria-hidden="true" className="text-[#5B6F67]">→</span>
                  <span className="w-[22px] h-[22px] rounded-full border border-black/15 shrink-0" style={{ backgroundColor: g.nearestHex }} />
                  <span className="min-w-0 truncate">
                    <span className="font-mono text-[12.5px]">{g.nearestHex}</span>{' '}
                    <span className="text-[#5B6F67]">{g.nearestName}</span>
                  </span>
                  <span className="ml-auto text-[12px] text-[#5B6F67] whitespace-nowrap">
                    {fmt(g.percent)}% da área · ΔE {fmt(g.deltaE)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyHex(g.nearestHex)}
                    aria-label={`Copiar ${g.nearestHex}`}
                    className="shrink-0 w-7 h-7 rounded-full bg-white text-[#0B2E25] flex items-center justify-center hover:bg-[#E7E3FB] transition-colors"
                  >
                    {copied === g.nearestHex ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <p className="text-[12px] text-[#5B6F67] mt-3">
            Bordas e contornos finos (antialiasing, texto fino) não entram na medição para não gerar falso desvio.
          </p>
        </div>
      )}
    </div>
  );
}
