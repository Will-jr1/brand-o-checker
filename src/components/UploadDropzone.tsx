import { useState } from 'react';
import type { DragEvent, KeyboardEvent, ReactNode } from 'react';
import { RefreshCw, AlertTriangle, CheckCircle2 } from 'lucide-react';

type Tone = 'emerald' | 'sky';

interface UploadDropzoneProps {
  icon: ReactNode;
  title: string;
  hint: string;
  tone: Tone;
  accept: (file: File) => boolean;
  rejectMessage: string;
  onFile: (file: File) => void;
  onBrowse: () => void;
  busy?: boolean;
  busyLabel?: string;
  loadedLabel?: string | null;
}

export default function UploadDropzone({
  icon,
  title,
  hint,
  tone,
  accept,
  rejectMessage,
  onFile,
  onBrowse,
  busy = false,
  busyLabel = 'Lendo arquivo…',
  loadedLabel = null
}: UploadDropzoneProps) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const surfaceClass = tone === 'emerald' ? 'bg-[#E7E3FB]' : 'bg-[#D3E7F7]';

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!accept(file)) {
      setError(rejectMessage);
      return;
    }
    setError(null);
    onFile(file);
  };

  const handleKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (busy) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onBrowse();
    }
  };

  return (
    <div
      role="button"
      tabIndex={busy ? -1 : 0}
      aria-disabled={busy}
      aria-label={`${title}. ${hint}`}
      onClick={() => {
        if (!busy) {
          setError(null);
          onBrowse();
        }
      }}
      onKeyDown={handleKey}
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={handleDrop}
      className={`w-full rounded-[20px] border-[1.5px] p-5 text-left transition-all duration-200 ${surfaceClass} ${
        busy
          ? 'border-[#0B2E25]/40 opacity-80 cursor-wait'
          : dragging
          ? 'border-[#0B2E25] -translate-y-0.5'
          : loadedLabel
          ? 'border-solid border-[#0C3B2E] hover:-translate-y-0.5 cursor-pointer'
          : 'border-dashed border-[#0B2E25]/30 hover:border-[#0B2E25] hover:-translate-y-0.5 cursor-pointer'
      }`}
    >
      <div className="flex items-center gap-3">
        <div className="w-[42px] h-[42px] rounded-[12px] bg-white text-[#0B2E25] flex items-center justify-center shrink-0">
          {busy ? <RefreshCw size={18} className="animate-spin" /> : icon}
        </div>
        <div className="min-w-0">
          <div className="text-[19px] font-medium tracking-[-0.02em] leading-[1.2] text-[#0B2E25]">
            {busy ? busyLabel : dragging ? 'Solte o arquivo aqui' : title}
          </div>
          <div className="text-[13px] text-[#5B6F67] mt-0.5 truncate">{hint}</div>
        </div>
      </div>

      {!busy && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {loadedLabel ? (
            <>
              <CheckCircle2 size={17} className="text-[#12663F] shrink-0" />
              <span className="bg-white rounded-full px-3 py-1 text-[12.5px] text-[#0B2E25] truncate max-w-full">
                {loadedLabel}
              </span>
              <span className="text-[12.5px] text-[#5B6F67]">· clique para trocar</span>
            </>
          ) : (
            <span className="text-[14px] text-[#5B6F67]">
              Clique para escolher ou arraste o arquivo aqui.
            </span>
          )}
        </div>
      )}

      {error && !busy && (
        <div className="mt-2 flex items-center gap-1.5 text-[12.5px] text-[#8C2620] font-medium">
          <AlertTriangle size={14} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}