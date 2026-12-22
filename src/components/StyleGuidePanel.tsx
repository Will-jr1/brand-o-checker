import { useEffect, useState } from 'react';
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
          <a href={url} download={`logo-p${logo.page}.png`} className="underline">Baixar PNG</a>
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
      <h3 className="text-[18px] font-medium mb-2">{title}</h3>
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

export default function StyleGuidePanel({ guide, file }: { guide: StyleGuide; file: File }) {
  return (
    <section aria-label="Style guide" className="border-b border-line py-16">
      <div className="max-w-[1280px] mx-auto px-5 sm:px-10 grid gap-8">
        <header>
          <h2 className="text-[32px] font-medium tracking-tight">Style guide</h2>
          <p className="text-mute max-w-[70ch]">{guide.summary}</p>
          <p className="text-[12.5px] text-faint mt-1">Gerado por IA: confira com o manual antes de usar.</p>
        </header>
        {guide.logos && guide.logos.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {guide.logos.map((l, i) => <LogoCard key={i} file={file} logo={l} />)}
          </div>
        )}
        <div className="grid gap-8 lg:grid-cols-2">
          <Voice title="Tom de voz" v={guide.toneOfVoice} />
          <Voice title="Direção de arte" v={guide.artDirection} />
        </div>
      </div>
    </section>
  );
}
