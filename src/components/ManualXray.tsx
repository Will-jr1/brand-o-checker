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
  nao: { label: 'Não fazer', cls: 'bg-[#F8D9D6] text-[#8C2620]' },
  sempre: { label: 'Fazer', cls: 'bg-[#D5F0E2] text-[#12663F]' },
  medida: { label: 'Medida', cls: 'bg-[#D3E7F7] text-[#0B2E25]' }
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

function Counter({ value, label, tone, suffix }: { value: number; label: string; tone: string; suffix?: string }) {
  const shown = useCountUp(value);
  return (
    <div className={`${tone} rounded-[20px] px-5 py-4`}>
      <div className="text-[34px] leading-none font-light tracking-[-0.03em] tabular-nums">
        {shown}
        {suffix && <span className="text-[16px] text-[#5B6F67] ml-0.5">{suffix}</span>}
      </div>
      <div className="text-[13px] text-[#0B2E25]/75 mt-1.5">{label}</div>
    </div>
  );
}

function PageButton({ page, onClick }: { page: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 text-[12px] font-medium text-[#0C3B2E] bg-[#F1F0E4] hover:bg-[#E7E3FB] rounded-full px-2.5 py-1 transition-colors shrink-0"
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
    <li key={r.id} className="grid gap-1.5 bg-[#F1F0E4] rounded-[14px] px-3.5 py-3">
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${KIND_STYLE[r.kind].cls}`}>
          {KIND_STYLE[r.kind].label}
        </span>
        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-white text-[#0B2E25]">{TOPIC_LABEL[r.topic]}</span>
        <span
          className={`text-[11px] px-2 py-0.5 rounded-full ${
            r.inScore ? 'bg-[#0C3B2E] text-white' : 'bg-white text-[#5B6F67]'
          }`}
        >
          {r.inScore ? 'Entra no score' : 'Revisão manual'}
        </span>
        <span className="ml-auto">
          <PageButton page={r.page} onClick={() => openPreview(r.page, r.box, TOPIC_LABEL[r.topic])} />
        </span>
      </div>
      <p className="text-[14px] text-[#0B2E25] leading-snug">{r.text}</p>
    </li>
  );

  return (
    <div>
      <div className="flex justify-between items-end gap-5 flex-wrap mb-6">
        <div>
          <h2 className="font-light tracking-[-0.035em] leading-[1.04] text-[clamp(30px,3.6vw,46px)]">Raio-X do manual</h2>
          <p className="text-[15px] text-[#5B6F67] mt-2 max-w-[44em]">
            Isto é o que lemos em <b className="font-medium text-[#0B2E25]">{xray.fileName}</b>. Cada item mostra a página de origem:
            desmarque o que estiver errado antes de analisar as peças.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <Counter value={xray.pagesWithText} suffix={`/${xray.numPages}`} label="páginas com texto lido" tone="bg-[#E7E3FB]" />
        <Counter value={xray.colors.length} label="cores com código" tone="bg-[#D3E7F7]" />
        <Counter value={xray.fonts.length} label="fontes embutidas" tone="bg-[#E8E7D5]" />
        <Counter value={xray.rules.length} label="regras em texto" tone="bg-[#BEB0F3]/60" />
        <Counter value={xray.pantones.length} label="códigos Pantone" tone="bg-[#E8E7D5]" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1.25fr_1fr] gap-6 items-start">
        <div className="grid gap-6">
          {/* CORES */}
          <section className="bg-white rounded-[24px] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
              <h3 className="text-[20px] font-medium tracking-[-0.02em]">Cores lidas</h3>
              {xray.colors.length > 0 && (
                <div className="flex gap-3 text-[12.5px] text-[#5B6F67]">
                  <button type="button" onClick={() => setAllColors(true)} className="underline underline-offset-4 hover:text-[#0B2E25]">
                    Marcar todas
                  </button>
                  <button type="button" onClick={() => setAllColors(false)} className="underline underline-offset-4 hover:text-[#0B2E25]">
                    Desmarcar todas
                  </button>
                </div>
              )}
            </div>

            {xray.colors.length === 0 ? (
              <p className="text-[14px] text-[#5B6F67]">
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
                      className={`rounded-[16px] p-3 grid gap-2.5 transition-colors ${
                        on ? 'bg-[#F1F0E4]' : 'bg-[#F1F0E4]/50 opacity-70'
                      } ${active ? 'ring-2 ring-[#FF2E93]' : ''}`}
                    >
                      <div className="flex gap-3 items-center">
                        <span className="w-14 h-14 rounded-[12px] border border-black/10 shrink-0" style={{ backgroundColor: c.hex }} />
                        <div className="min-w-0">
                          <div className="text-[14px] font-medium truncate">{c.name ?? 'Cor sem nome'}</div>
                          <div className="font-mono text-[12.5px] text-[#5B6F67]">{c.hex}</div>
                        </div>
                        <span className="ml-auto self-start">
                          <PageButton page={c.page} onClick={() => openPreview(c.page, c.box, c.hex)} />
                        </span>
                      </div>

                      {(c.rgb || c.cmyk || c.pantone) && (
                        <div className="flex flex-wrap gap-1.5 text-[11.5px] text-[#0B2E25]">
                          {c.rgb && <span className="bg-white rounded-full px-2 py-0.5">RGB {c.rgb.join(' ')}</span>}
                          {c.cmyk && <span className="bg-white rounded-full px-2 py-0.5">CMYK {c.cmyk.join(' ')}</span>}
                          {c.pantone && <span className="bg-white rounded-full px-2 py-0.5">Pantone {c.pantone}</span>}
                        </div>
                      )}

                      {shareOf(c.hex) && (
                        <div className="text-[12px] text-[#0C3B2E] font-medium">Proporção no manual: {shareOf(c.hex)}</div>
                      )}

                      <label className="flex items-center gap-2 text-[12.5px] text-[#0B2E25] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => toggleColor(c.hex, c.name)}
                          className="accent-[#0C3B2E] rounded"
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
          <section className="bg-white rounded-[24px] p-5 sm:p-6">
            <h3 className="text-[20px] font-medium tracking-[-0.02em] mb-3">Tipografia</h3>
            {xray.fonts.length === 0 ? (
              <p className="text-[14px] text-[#5B6F67]">Não foi possível identificar fontes embutidas neste PDF.</p>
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
                        className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-[13.5px] transition-colors ${
                          isPrimary ? 'bg-[#0C3B2E] text-white' : 'bg-[#F1F0E4] text-[#0B2E25] hover:bg-[#E7E3FB]'
                        }`}
                      >
                        <span className="font-medium">{f.name}</span>
                        <span className={isPrimary ? 'text-white/70 text-[12px]' : 'text-[#5B6F67] text-[12px]'}>
                          {Math.round((f.chars / totalChars) * 100)}% do texto
                        </span>
                        {(isPrimary || isSecondary) && (
                          <span
                            className={`text-[10.5px] font-semibold px-1.5 py-0.5 rounded-full ${
                              isPrimary ? 'bg-white/20' : 'bg-white text-[#0B2E25]'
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
                  <p className="text-[13px] text-[#5B6F67] mt-3">
                    Tamanhos mais usados no documento: {xray.sizes.map((s) => `${s}pt`).join(' · ')}
                  </p>
                )}
                <p className="text-[12.5px] text-[#5B6F67] mt-1.5">
                  As fontes vêm do PDF e podem ser as do próprio documento, não as da marca. Clique para definir como primária.
                </p>
              </>
            )}
          </section>

          {/* REGRAS */}
          <section className="bg-white rounded-[24px] p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-1">
              <h3 className="text-[20px] font-medium tracking-[-0.02em]">Regras encontradas no texto</h3>
              {xray.rules.length > 0 && (
                <div role="group" aria-label="Filtrar regras" className="inline-flex bg-[#F1F0E4] rounded-full p-1 gap-0.5">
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
                      className={`px-3 py-1 rounded-full text-[12.5px] font-medium transition-colors ${
                        ruleFilter === id ? 'bg-[#0C3B2E] text-white' : 'text-[#0B2E25] hover:bg-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <p className="text-[13px] text-[#5B6F67] mb-4">
              Frases com “não”, “nunca”, “sempre”, medidas e proporções. “Entra no score” = o motor já mede (aderência à paleta, proporção cromática e contraste nas bordas).
              O resto vira lembrete de revisão manual.
            </p>

            {xray.rules.length === 0 ? (
              <p className="text-[14px] text-[#5B6F67]">
                Nenhuma regra em texto corrido foi encontrada. Manuais muito visuais costumam ter poucas frases.
              </p>
            ) : (
              <>
                <ul className="list-none p-0 grid gap-2">{visibleRules.map(ruleRow)}</ul>
                {filteredRules.length > 8 && (
                  <button
                    type="button"
                    onClick={() => setShowAllRules((v) => !v)}
                    className="mt-3 text-[13px] text-[#0C3B2E] font-medium underline underline-offset-4"
                  >
                    {showAllRules ? 'Mostrar menos' : `Ver todas (${filteredRules.length})`}
                  </button>
                )}
              </>
            )}
          </section>

          {/* NÃO LIDO */}
          <section className="bg-[#E8E7D5] rounded-[24px] p-5 sm:p-6">
            <h3 className="text-[18px] font-medium tracking-[-0.02em] mb-2 flex items-center gap-2">
              <Info size={17} /> O que não conseguimos ler
            </h3>
            <ul className="list-disc pl-5 grid gap-1 text-[13.5px] text-[#0B2E25]">
              {xray.notRead.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </section>
        </div>

        {/* PRÉVIA DA PÁGINA */}
        <div ref={previewCardRef} className="lg:sticky lg:top-6">
          <div className="bg-white rounded-[24px] p-4 sm:p-5">
            {!preview ? (
              <div className="text-center py-10 px-4">
                <MapPin size={22} className="mx-auto text-[#5B6F67]" />
                <p className="text-[14px] text-[#5B6F67] mt-2">
                  Clique em “p. N” numa cor ou regra para ver a página do manual com o trecho destacado.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="text-[14px] font-medium min-w-0 truncate">
                    Página {preview.page} <span className="text-[#5B6F67] font-normal">· {preview.label}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPreview(null);
                      setPreviewState('idle');
                    }}
                    aria-label="Fechar prévia"
                    className="w-7 h-7 rounded-full bg-[#F1F0E4] hover:bg-[#E7E3FB] flex items-center justify-center shrink-0"
                  >
                    <X size={14} />
                  </button>
                </div>
                {!file ? (
                  <p className="text-[13px] text-[#5B6F67]">O arquivo original não está mais disponível para mostrar a página.</p>
                ) : (
                  <div className="relative rounded-[12px] overflow-hidden bg-[#F1F0E4] min-h-[240px]">
                    {previewState === 'loading' && (
                      <div className="absolute inset-0 grid place-items-center text-[13px] text-[#5B6F67]">Abrindo página…</div>
                    )}
                    {previewState === 'error' && (
                      <div className="absolute inset-0 grid place-items-center text-[13px] text-[#8C2620] px-4 text-center">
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
