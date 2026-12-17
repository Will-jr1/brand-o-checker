import { useEffect, useRef, useState } from 'react';
import { Info, MapPin, X } from 'lucide-react';
import type { BrandRules } from '../types';
import type { ManualXray as ManualXrayData, RuleTopic, XrayRule } from '../lib/manualXray';
import type { PageBox } from '../lib/pdfText';

interface ManualXrayProps {
  xray: ManualXrayData;
  /** o PDF original, para mostrar a página de onde cada item veio */
  file: File | null;
  rules: BrandRules;
  onRulesChange: (next: BrandRules) => void;
}

interface Preview {
  page: number;
  box: PageBox;
  label: string;
}

const TOPIC_LABEL: Record<RuleTopic, string> = {
  cor: 'Cor',
  contraste: 'Contraste',
  logo: 'Logo',
  tipografia: 'Tipografia',
  tom: 'Tom de voz',
  imagem: 'Imagem',
  outro: 'Geral'
};

const KIND_STYLE = {
  nao: { label: 'Não fazer', cls: 'bg-fail-bg text-fail' },
  sempre: { label: 'Fazer', cls: 'bg-pass-bg text-pass' },
  medida: { label: 'Medida', cls: 'bg-sunken text-ink' }
} as const;

const norm = (s: string | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, '');

function useCountUp(target: number, duration = 700) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || target === 0) {
      setValue(target);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      setValue(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  return value;
}

function Counter({ value, label, suffix, wide }: { value: number; label: string; suffix?: string; wide?: boolean }) {
  const shown = useCountUp(value);
  return (
    <div className={`bg-white px-5 py-4 ${wide ? 'col-span-2 lg:col-span-1' : ''}`}>
      <div className="font-normal text-[34px] leading-none tracking-[-0.04em] tabular-nums text-ink">
        {shown}
        {suffix && <span className="font-mono text-[12px] text-faint ml-0.5 tracking-normal">{suffix}</span>}
      </div>
      <div className="text-[12.5px] text-mute mt-2">{label}</div>
    </div>
  );
}

function PageButton({ page, onClick }: { page: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 font-mono text-[11px] text-ink bg-white border border-line-strong hover:border-ink rounded-md px-2 py-1 transition-colors shrink-0"
      aria-label={`Ver a página ${page} do manual`}
    >
      <MapPin size={11} />
      p. {page}
    </button>
  );
}

export default function ManualXray({ xray, file, rules, onRulesChange }: ManualXrayProps) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewState, setPreviewState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [ruleFilter, setRuleFilter] = useState<'todas' | 'score' | 'manual'>('todas');
  const [showAllRules, setShowAllRules] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const previewCardRef = useRef<HTMLDivElement>(null);
  const reqRef = useRef(0);

  const paletteColors = rules.palette?.colors ?? [];
  const includedHex = new Set(paletteColors.map((c) => (c.hex ?? '').toUpperCase()));
  const shareOf = (hex: string) => {
    const v = paletteColors.find((p) => (p.hex ?? '').toUpperCase() === hex)?.expectedShare;
    return v && v !== '—' && v !== '-' ? v : null;
  };

  // Renderiza a página com o item destacado
  useEffect(() => {
    if (!preview || !file) return;
    const id = ++reqRef.current;
    setPreviewState('loading');
    (async () => {
      try {
        const { renderPagePreview } = await import('../lib/pdfText');
        const src = await renderPagePreview(file, preview.page, 560, preview.box);
        if (id !== reqRef.current) return;
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.width = src.width;
        canvas.height = src.height;
        canvas.getContext('2d')?.drawImage(src, 0, 0);
        setPreviewState('ready');
      } catch {
        if (id === reqRef.current) setPreviewState('error');
      }
    })();
  }, [preview, file]);

  // Nova leitura = prévia antiga não vale mais
  useEffect(() => {
    setPreview(null);
    setPreviewState('idle');
    setShowAllRules(false);
  }, [xray]);

  const openPreview = (page: number, box: PageBox, label: string) => {
    setPreview({ page, box, label });
    if (window.matchMedia?.('(max-width: 1023px)').matches) {
      window.setTimeout(() => previewCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
    }
  };

  const toggleColor = (hex: string, name?: string) => {
    const has = includedHex.has(hex);
    const next = has
      ? paletteColors.filter((c) => (c.hex ?? '').toUpperCase() !== hex)
      : [
          ...paletteColors,
          { name: name ? `${name} (${hex})` : `Cor (${hex})`, hex, role: 'Secundária', expectedShare: '—' }
        ];
    onRulesChange({ ...rules, palette: { ...rules.palette, colors: next } });
  };

  const setAllColors = (on: boolean) => {
    const xrayHex = new Set(xray.colors.map((c) => c.hex));
    const custom = paletteColors.filter((c) => !xrayHex.has((c.hex ?? '').toUpperCase()));
    const fromManual = on
      ? xray.colors.map((c, i) => {
          const existing = paletteColors.find((p) => (p.hex ?? '').toUpperCase() === c.hex);
          return (
            existing ?? {
              name: c.name ? `${c.name} (${c.hex})` : `Cor ${i + 1} (${c.hex})`,
              hex: c.hex,
              role: i < 4 ? 'Principal' : 'Secundária',
              expectedShare: '—'
            }
          );
        })
      : [];
    onRulesChange({ ...rules, palette: { ...rules.palette, colors: [...fromManual, ...custom] } });
  };

  const setPrimaryFont = (name: string) => {
    const prev = rules.typography?.primaryFont;
    onRulesChange({
      ...rules,
      typography: {
        ...rules.typography,
        primaryFont: name,
        secondaryFont: prev && norm(prev) !== norm(name) ? prev : rules.typography?.secondaryFont
      }
    });
  };

  const totalChars = xray.fonts.reduce((n, f) => n + f.chars, 0) || 1;
  const filteredRules = xray.rules.filter((r) =>
    ruleFilter === 'todas' ? true : ruleFilter === 'score' ? r.inScore : !r.inScore
  );
  const inScoreCount = xray.rules.filter((r) => r.inScore).length;
  const visibleRules = showAllRules ? filteredRules : filteredRules.slice(0, 8);

  const ruleRow = (r: XrayRule) => (
    <li key={r.id} className="grid gap-1.5 bg-paper border border-line rounded-lg px-3.5 py-3">
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className={`font-mono text-[10.5px] uppercase tracking-[0.06em] font-medium px-1.5 py-0.5 rounded ${KIND_STYLE[r.kind].cls}`}>
          {KIND_STYLE[r.kind].label}
        </span>
        <span className="font-mono text-[10.5px] uppercase tracking-[0.06em] px-1.5 py-0.5 rounded bg-white border border-line text-ink">{TOPIC_LABEL[r.topic]}</span>
        <span
          className={`font-mono text-[10.5px] uppercase tracking-[0.06em] px-1.5 py-0.5 rounded ${
            r.inScore ? 'bg-ink text-paper' : 'bg-white border border-line text-mute'
          }`}
        >
          {r.inScore ? 'Entra no score' : 'Revisão manual'}
        </span>
        <span className="ml-auto">
          <PageButton page={r.page} onClick={() => openPreview(r.page, r.box, TOPIC_LABEL[r.topic])} />
        </span>
      </div>
      <p className="text-[14px] text-ink leading-snug">{r.text}</p>
    </li>
  );

  return (
    <div>
      <div className="flex justify-between items-end gap-5 flex-wrap mb-6">
        <div>
          <h2 className="font-normal tracking-[-0.035em] leading-[1.05] text-[clamp(28px,3.4vw,42px)]">Raio-X do manual</h2>
          <p className="text-[15px] text-mute mt-2 max-w-[44em]">
            Isto é o que lemos em <b className="font-medium text-ink">{xray.fileName}</b>. Cada item mostra a página de origem:
            desmarque o que estiver errado antes de analisar as peças.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-px bg-line border border-line rounded-xl overflow-hidden mb-6">
        <Counter value={xray.pagesWithText} suffix={`/${xray.numPages}`} label="páginas com texto lido" />
        <Counter value={xray.colors.length} label="cores com código" />
        <Counter value={xray.fonts.length} label="fontes embutidas" />
        <Counter value={xray.rules.length} label="regras em texto" />
        <Counter value={xray.pantones.length} label="códigos Pantone" wide />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-6 items-start">
        <div className="grid gap-6">
          {/* CORES */}
          <section className="bg-white border border-line rounded-xl p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
              <h3 className="text-[20px] font-medium tracking-[-0.02em]">Cores lidas</h3>
              {xray.colors.length > 0 && (
                <div className="flex gap-3 text-[12.5px] text-mute">
                  <button type="button" onClick={() => setAllColors(true)} className="underline underline-offset-4 hover:text-ink">
                    Marcar todas
                  </button>
                  <button type="button" onClick={() => setAllColors(false)} className="underline underline-offset-4 hover:text-ink">
                    Desmarcar todas
                  </button>
                </div>
              )}
            </div>

            {xray.colors.length === 0 ? (
              <p className="text-[14px] text-mute">
                Nenhuma cor com HEX ou RGB escrito foi encontrada. Preencha a paleta no JSON ou use um manual que traga os códigos como texto.
              </p>
            ) : (
              <ul className="list-none p-0 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {xray.colors.map((c) => {
                  const on = includedHex.has(c.hex);
                  const active = preview?.page === c.page && preview.label === c.hex;
                  return (
                    <li
                      key={c.hex}
                      className={`rounded-lg border p-3 grid gap-2.5 transition-colors ${
                        on ? 'bg-paper border-line' : 'bg-paper/50 border-line-soft opacity-70'
                      } ${active ? 'ring-2 ring-flag' : ''}`}
                    >
                      <div className="flex gap-3 items-center">
                        <span className="w-14 h-14 rounded-md border border-black/10 shrink-0" style={{ backgroundColor: c.hex }} />
                        <div className="min-w-0">
                          <div className="text-[14px] font-medium truncate">{c.name ?? 'Cor sem nome'}</div>
                          <div className="font-mono text-[12.5px] text-mute">{c.hex}</div>
                        </div>
                        <span className="ml-auto self-start">
                          <PageButton page={c.page} onClick={() => openPreview(c.page, c.box, c.hex)} />
                        </span>
                      </div>

                      {(c.rgb || c.cmyk || c.pantone) && (
                        <div className="flex flex-wrap gap-1.5 text-[11.5px] text-ink">
                          {c.rgb && <span className="bg-white border border-line font-mono rounded px-1.5 py-0.5">RGB {c.rgb.join(' ')}</span>}
                          {c.cmyk && <span className="bg-white border border-line font-mono rounded px-1.5 py-0.5">CMYK {c.cmyk.join(' ')}</span>}
                          {c.pantone && <span className="bg-white border border-line font-mono rounded px-1.5 py-0.5">Pantone {c.pantone}</span>}
                        </div>
                      )}

                      {shareOf(c.hex) && (
                        <div className="text-[12px] text-ink font-medium">Proporção no manual: {shareOf(c.hex)}</div>
                      )}

                      <label className="flex items-center gap-2 text-[12.5px] text-ink cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggleColor(c.hex, c.name)}
                          className="accent-ink rounded"
                        />
                        Usar na paleta
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* TIPOGRAFIA */}
          <section className="bg-white border border-line rounded-xl p-5 sm:p-6">
            <h3 className="text-[20px] font-medium tracking-[-0.02em] mb-3">Tipografia</h3>
            {xray.fonts.length === 0 ? (
              <p className="text-[14px] text-mute">Não foi possível identificar fontes embutidas neste PDF.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  {xray.fonts.slice(0, 8).map((f) => {
                    const isPrimary = norm(rules.typography?.primaryFont) === norm(f.name);
                    const isSecondary = norm(rules.typography?.secondaryFont) === norm(f.name);
                    return (
                      <button
                        key={f.name}
                        type="button"
                        onClick={() => setPrimaryFont(f.name)}
                        className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-[13.5px] transition-colors ${
                          isPrimary
                            ? 'bg-ink text-paper border-ink'
                            : 'bg-paper text-ink border-line hover:border-ink'
                        }`}
                      >
                        <span className="font-medium">{f.name}</span>
                        <span className={isPrimary ? 'text-white/70 text-[12px]' : 'text-mute text-[12px]'}>
                          {Math.round((f.chars / totalChars) * 100)}% do texto
                        </span>
                        {(isPrimary || isSecondary) && (
                          <span
                            className={`font-mono text-[10px] uppercase tracking-[0.06em] px-1.5 py-0.5 rounded ${
                              isPrimary ? 'bg-white/20' : 'bg-white border border-line text-ink'
                            }`}
                          >
                            {isPrimary ? 'Primária' : 'Secundária'}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {xray.sizes.length > 0 && (
                  <p className="text-[13px] text-mute mt-3">
                    Tamanhos mais usados no documento: {xray.sizes.map((s) => `${s}pt`).join(' · ')}
                  </p>
                )}
                <p className="text-[12.5px] text-mute mt-1.5">
                  As fontes vêm do PDF e podem ser as do próprio documento, não as da marca. Clique para definir como primária.
                </p>
              </>
            )}
          </section>

          {/* REGRAS */}
          <section className="bg-white border border-line rounded-xl p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
              <h3 className="text-[20px] font-medium tracking-[-0.02em]">Regras encontradas no texto</h3>
              {xray.rules.length > 0 && (
                <div role="group" aria-label="Filtrar regras" className="inline-flex bg-sunken rounded-md p-0.5 border border-line-strong">
                  {(
                    [
                      ['todas', `Todas (${xray.rules.length})`],
                      ['score', `No score (${inScoreCount})`],
                      ['manual', `Revisão manual (${xray.rules.length - inScoreCount})`]
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setRuleFilter(id);
                        setShowAllRules(false);
                      }}
                      className={`px-3 py-1 rounded text-[12.5px] font-medium transition-colors ${
                        ruleFilter === id ? 'bg-ink text-paper' : 'text-mute hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="text-[13px] text-mute mb-4">
              Frases com “não”, “nunca”, “sempre”, medidas e proporções. “Entra no score” = o motor já mede (aderência à paleta, proporção cromática e contraste nas bordas).
              O resto vira lembrete de revisão manual.
            </p>

            {xray.rules.length === 0 ? (
              <p className="text-[14px] text-mute">
                Nenhuma regra em texto corrido foi encontrada. Manuais muito visuais costumam ter poucas frases.
              </p>
            ) : (
              <>
                <ul className="list-none p-0 grid gap-2">{visibleRules.map(ruleRow)}</ul>
                {filteredRules.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllRules((v) => !v)}
                    className="mt-3 text-[13px] text-ink font-medium underline underline-offset-4"
                  >
                    {showAllRules ? 'Mostrar menos' : `Ver todas (${filteredRules.length})`}
                  </button>
                )}
              </>
            )}
          </section>

          {/* NÃO LIDO */}
          <section className="bg-sunken border border-line rounded-xl p-5 sm:p-6">
            <h3 className="text-[18px] font-medium tracking-[-0.02em] mb-2 flex items-center gap-2">
              <Info size={17} /> O que não conseguimos ler
            </h3>
            <ul className="list-disc pl-5 grid gap-1 text-[13.5px] text-ink">
              {xray.notRead.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </section>
        </div>

        {/* PRÉVIA DA PÁGINA */}
        <div ref={previewCardRef} className="lg:sticky lg:top-6">
          <div className="bg-white border border-line rounded-xl p-4 sm:p-5">
            {!preview ? (
              <div className="text-center py-10 px-4">
                <MapPin size={22} className="mx-auto text-mute" />
                <p className="text-[14px] text-mute mt-2">
                  Clique em “p. N” numa cor ou regra para ver a página do manual com o trecho destacado.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="text-[14px] font-medium min-w-0 truncate">
                    Página {preview.page} <span className="text-mute font-normal">· {preview.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPreview(null);
                      setPreviewState('idle');
                    }}
                    aria-label="Fechar prévia"
                    className="w-7 h-7 rounded-md bg-sunken hover:bg-line flex items-center justify-center shrink-0 transition-colors"
                  >
                    <X size={14} />
                  </button>
                </div>
                {!file ? (
                  <p className="text-[13px] text-mute">O arquivo original não está mais disponível para mostrar a página.</p>
                ) : (
                  <div className="relative rounded-md overflow-hidden bg-sunken min-h-[240px]">
                    {previewState === 'loading' && (
                      <div className="absolute inset-0 grid place-items-center text-[13px] text-mute">Abrindo página…</div>
                    )}
                    {previewState === 'error' && (
                      <div className="absolute inset-0 grid place-items-center text-[13px] text-fail px-4 text-center">
                        Não foi possível renderizar esta página.
                      </div>
                    )}
                    <canvas
                      ref={canvasRef}
                      role="img"
                      aria-label={`Página ${preview.page} do manual com o trecho destacado`}
                      className={`block w-full h-auto transition-opacity duration-200 ${previewState === 'ready' ? 'opacity-100' : 'opacity-0'}`}
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
