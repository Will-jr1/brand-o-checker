import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { parseHex, wcagRatio } from '../lib/color';
import type { StyleGuide, VoiceGuide } from '../types';

type Logo = NonNullable<StyleGuide['logos']>[number];

// Recorta o logo da página renderizada, com uma pequena folga
async function cropLogo(file: File, { page, box }: Logo): Promise<string> {
  const { renderPagePreview } = await import('../lib/pdfText');
  const src = await renderPagePreview(file, page, 1400);
  const [y0, x0, y1, x1] = box.map((v) => v / 1000);
  const pad = 0.015;
  const x = Math.max(0, x0 - pad) * src.width;
  const y = Math.max(0, y0 - pad) * src.height;
  const w = Math.min(1, x1 + pad) * src.width - x;
  const h = Math.min(1, y1 + pad) * src.height - y;
  if (!(w > 1 && h > 1)) throw new Error('Recorte inválido');
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  out.getContext('2d')!.drawImage(src, x, y, w, h, 0, 0, w, h);
  return out.toDataURL('image/png');
}

function LogoCard({ file, logo }: { file: File; logo: Logo }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let off = false;
    setUrl(null);
    setFailed(false);
    cropLogo(file, logo).then(
      (u) => !off && setUrl(u),
      () => !off && setFailed(true)
    );
    return () => {
      off = true;
    };
  }, [file, logo]);

  return (
    <figure className="rounded-lg border border-line bg-white p-3">
      <div className="h-32 flex items-center justify-center">
        {url ? (
          <img src={url} alt={logo.label} className="max-h-full max-w-full" />
        ) : (
          <span className="text-[12px] text-mute">{failed ? 'Não foi possível recortar' : 'Recortando…'}</span>
        )}
      </div>
      <figcaption className="mt-2 flex justify-between gap-2 text-[12.5px]">
        <span>{logo.label} <span className="text-faint">p. {logo.page}</span></span>
        {url && (
          <a href={url} download={`recorte-p${logo.page}.png`} className="underline">Baixar PNG</a>
        )}
      </figcaption>
    </figure>
  );
}

function Voice({ title, v }: { title: string; v?: VoiceGuide }) {
  if (!v) return null;
  const lists = [
    ['Faça', v.dos],
    ['Evite', v.donts]
  ] as const;
  return (
    <div>
      {title && <h3 className="text-[18px] font-medium mb-2">{title}</h3>}
      {v.description && <p className="text-[14px] text-mute">{v.description}</p>}
      {v.traits && v.traits.length > 0 && <p className="text-[14px] mt-2">{v.traits.join(', ')}</p>}
      <div className="grid sm:grid-cols-2 gap-4 mt-3">
        {lists.map(([label, items]) =>
          items?.length ? (
            <div key={label}>
              <h4 className="text-[13px] font-medium mb-1">{label}</h4>
              <ul className="list-disc pl-4 text-[13px] text-mute grid gap-1">
                {items.map((i) => <li key={i}>{i}</li>)}
              </ul>
            </div>
          ) : null
        )}
      </div>
    </div>
  );
}

const grid = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';

function Block({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-24">
      <h3 className="text-[22px] font-medium tracking-tight mb-4">{title}</h3>
      {children}
    </div>
  );
}

function Colors({ colors }: { colors: NonNullable<StyleGuide['colors']> }) {
  const [copied, setCopied] = useState('');
  const valid = colors.flatMap((c) => {
    const rgb = parseHex(c.hex);
    return rgb ? [{ ...c, rgb }] : [];
  });
  // Contraste calculado no navegador, não pela IA
  const pairs = valid
    .flatMap((a, i) => valid.slice(i + 1).map((b) => ({ a, b, r: wcagRatio(a.rgb, b.rgb) })))
    .filter((p) => p.r >= 4.5)
    .sort((x, y) => y.r - x.r)
    .slice(0, 8);
  const copy = (key: string, text: string) =>
    navigator.clipboard.writeText(text).then(() => setCopied(key), () => {});
  const css = `:root {\n${valid.map((c, i) => `  --color-${i + 1}: ${c.hex}; /* ${c.name.replace(/\*\//g, '')} */`).join('\n')}\n}`;

  return (
    <>
      <div className={grid}>
        {valid.map((c) => (
          <button key={c.hex} type="button" onClick={() => copy(c.hex, c.hex)} className="text-left rounded-lg border border-line bg-white overflow-hidden">
            <span className="block h-24" style={{ backgroundColor: c.hex }} />
            <span className="block p-3 text-[13px]">
              <b className="font-medium">{c.name}</b> <span className="text-faint">{c.group}</span>
              <span className="block font-mono text-[12px]">{copied === c.hex ? 'Copiado' : c.hex}</span>
              <span className="block text-mute">{c.usage}</span>
            </span>
          </button>
        ))}
      </div>
      {pairs.length > 0 && (
        <>
          <p className="text-[13px] text-mute mt-5 mb-2">Combinações com contraste para texto (WCAG 4,5:1 ou mais)</p>
          <div className="flex flex-wrap gap-2">
            {pairs.map((p) => (
              <span key={p.a.hex + p.b.hex} className="rounded-md border border-line px-3 py-2 text-[13px]" style={{ color: p.a.hex, backgroundColor: p.b.hex }}>
                Aa {p.r.toFixed(1)}:1
              </span>
            ))}
          </div>
        </>
      )}
      <button type="button" onClick={() => copy('css', css)} className="mt-4 underline text-[13px]">
        {copied === 'css' ? 'Variáveis copiadas' : 'Copiar variáveis CSS'}
      </button>
    </>
  );
}

export default function StyleGuidePanel({ guide, file }: { guide: StyleGuide; file: File }) {
  const { colors = [], typography = [], typeScale = [], logos = [], logoRules = [], misuses = [] } = guide;
  const sections = [
    { id: 'sg-cores', title: 'Cores', show: colors.length > 0, body: <Colors colors={colors} /> },
    {
      id: 'sg-tipografia',
      title: 'Tipografia',
      show: typography.length + typeScale.length > 0,
      body: (
        <>
          <div className={grid}>
            {typography.map((t, i) => (
              <div key={i}>
                <LogoCard file={file} logo={t} />
                <p className="text-[12.5px] text-mute mt-1">{t.role} {t.weights}</p>
              </div>
            ))}
          </div>
          <dl className="mt-4 text-[14px]">
            {typeScale.map((t) => (
              <div key={t.level} className="flex justify-between gap-4 border-b border-line py-2">
                <dt>{t.level}</dt>
                <dd className="text-mute">{t.spec}</dd>
              </div>
            ))}
          </dl>
        </>
      )
    },
    {
      id: 'sg-logo',
      title: 'Logo',
      show: logos.length + logoRules.length > 0,
      body: (
        <>
          <div className={grid}>{logos.map((l, i) => <LogoCard key={i} file={file} logo={l} />)}</div>
          <ul className="list-disc pl-4 mt-4 text-[14px] text-mute">{logoRules.map((r) => <li key={r}>{r}</li>)}</ul>
        </>
      )
    },
    {
      id: 'sg-proibidos',
      title: 'Usos proibidos',
      show: misuses.length > 0,
      body: <div className={grid}>{misuses.map((l, i) => <LogoCard key={i} file={file} logo={l} />)}</div>
    },
    { id: 'sg-tom', title: 'Tom de voz', show: !!guide.toneOfVoice, body: <Voice title="" v={guide.toneOfVoice} /> },
    { id: 'sg-arte', title: 'Direção de arte', show: !!guide.artDirection, body: <Voice title="" v={guide.artDirection} /> }
  ].filter((s) => s.show);

  return (
    <section aria-label="Style guide" className="border-b border-line py-16">
      <div className="max-w-[1280px] mx-auto px-5 sm:px-10">
        <header className="mb-10">
          <h2 className="text-[32px] font-medium tracking-tight">Style guide</h2>
          <p className="text-mute max-w-[70ch]">{guide.summary}</p>
          <p className="text-[12.5px] text-faint mt-1">Gerado por IA: confira com o manual antes de usar.</p>
        </header>
        <div className="grid gap-10 lg:grid-cols-[180px_minmax(0,1fr)]">
          <nav aria-label="Seções do style guide" className="flex flex-wrap gap-3 lg:flex-col lg:sticky lg:top-24 lg:self-start text-[14px]">
            {sections.map((s) => <a key={s.id} href={`#${s.id}`} className="text-mute hover:text-ink">{s.title}</a>)}
          </nav>
          <div className="grid gap-14">
            {sections.map((s) => <Block key={s.id} id={s.id} title={s.title}>{s.body}</Block>)}
          </div>
        </div>
      </div>
    </section>
  );
}
