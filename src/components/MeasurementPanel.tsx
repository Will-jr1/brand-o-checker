import type { Measurements } from '../types';

const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });

const STATUS_TEXT: Record<string, string> = {
  pass: 'text-pass',
  warn: 'text-warn',
  fail: 'text-fail'
};

export default function MeasurementPanel({ m }: { m: Measurements }) {
  const shares = m.tokenShares.filter((t) => t.percentOfBrandArea > 0.05 || t.expectedMin !== undefined);
  const hasExpected = shares.some((t) => t.expectedMin !== undefined);

  return (
    <div className="grid gap-6 mb-5">
      {shares.length > 0 && (
        <section aria-label="Proporção cromática">
          <h4 className="eyebrow mb-1.5">Proporção cromática</h4>
          <p className="text-[12.5px] text-mute mb-3 leading-relaxed">
            Calculada sobre a área que está na paleta ({fmt(m.brandAreaPercent)}% da peça).
            {hasExpected ? ' A faixa cinza é o que o manual pede.' : ' O manual não traz proporções legíveis para comparar.'}
          </p>
          <ul className="list-none p-0 grid gap-3">
            {shares.map((t) => (
              <li key={t.hex} className="grid gap-1.5">
                <div className="flex items-center gap-2 text-[12.5px]">
                  <span className="w-3.5 h-3.5 rounded-[3px] border border-black/15 shrink-0" style={{ backgroundColor: t.hex }} />
                  <span className="truncate text-ink">{t.name}</span>
                  <span className="ml-auto whitespace-nowrap font-mono text-[11.5px] tabular-nums">
                    <b className={`font-medium ${t.status ? STATUS_TEXT[t.status] : 'text-ink'}`}>{fmt(t.percentOfBrandArea)}%</b>
                    {t.expectedLabel && <span className="text-faint"> · manual {t.expectedLabel}</span>}
                  </span>
                </div>
                <div
                  className="relative h-2 rounded-full bg-sunken border border-line overflow-hidden"
                  role="img"
                  aria-label={`${t.name}: ${fmt(t.percentOfBrandArea)}% da área da marca${t.expectedLabel ? `, manual pede ${t.expectedLabel}` : ''}`}
                >
                  {t.expectedMin !== undefined && t.expectedMax !== undefined && (
                    <span
                      className="absolute inset-y-0 bg-ink/15 border-x border-ink/40"
                      style={{ left: `${t.expectedMin}%`, width: `${Math.max(1, t.expectedMax - t.expectedMin)}%` }}
                    />
                  )}
                  <span
                    className="absolute inset-y-0 left-0 rounded-full border border-black/20"
                    style={{ width: `${Math.min(100, t.percentOfBrandArea)}%`, backgroundColor: t.hex }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {m.edgePairs.length > 0 && (
        <section aria-label="Combinações de cores que se tocam">
          <h4 className="eyebrow mb-1.5">Cores da marca que se tocam</h4>
          <p className="text-[12.5px] text-mute mb-3 leading-relaxed">
            Contraste WCAG medido nas bordas entre duas cores oficiais (mínimo {m.minWcag}:1). Texto precisa passar; formas decorativas toleram menos.
          </p>
          <ul className="list-none p-0 grid gap-1.5">
            {m.edgePairs.slice(0, 5).map((p) => (
              <li
                key={`${p.aHex}-${p.bHex}`}
                className="flex items-center gap-2.5 bg-paper border border-line rounded-lg px-3 py-2 text-[12.5px]"
              >
                <span className="relative w-8 h-5 shrink-0" aria-hidden="true">
                  <span className="absolute left-0 top-0 w-5 h-5 rounded-full border border-black/15" style={{ backgroundColor: p.aHex }} />
                  <span className="absolute left-3 top-0 w-5 h-5 rounded-full border border-black/15" style={{ backgroundColor: p.bHex }} />
                </span>
                <span className="truncate text-ink">
                  {p.aName} ↔ {p.bName}
                </span>
                <span className="ml-auto flex items-center gap-2 whitespace-nowrap">
                  <span className="font-mono text-[11px] text-faint tabular-nums">{fmt(p.percent)}% das bordas</span>
                  <span
                    className={`font-mono text-[11.5px] font-medium px-1.5 py-0.5 rounded tabular-nums ${
                      p.low ? 'bg-fail-bg text-fail' : 'bg-pass-bg text-pass'
                    }`}
                  >
                    {fmt(p.ratio)}:1
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
