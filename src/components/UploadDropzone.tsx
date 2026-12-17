import { useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import { RefreshCw, AlertTriangle, CheckCircle2, X } from 'lucide-react';

export interface LoadedItem {
  id: string;
  name: string;
}

interface UploadDropzoneProps {
  icon: ReactNode;
  title: string;
  hint: string;
  accept: (file: File) => boolean;
  acceptFiles?: (files: File[]) => { valid: File[]; rejectedCount: number };
  rejectMessage: string;
  onFile: (file: File) => void;
  onFiles?: (files: File[]) => void;
  onBrowse: () => void;
  busy?: boolean;
  busyLabel?: string;
  loadedLabel?: string | null;
  loadedItems?: LoadedItem[];
  /** quando presente, cada item carregado ganha um botão de remover */
  onRemoveItem?: (id: string) => void;
}

export default function UploadDropzone({
  icon,
  title,
  hint,
  accept,
  acceptFiles,
  rejectMessage,
  onFile,
  onFiles,
  onBrowse,
  busy = false,
  busyLabel = 'Lendo arquivo…',
  loadedLabel = null,
  loadedItems = [],
  onRemoveItem
}: UploadDropzoneProps) {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasLoaded = Boolean(loadedLabel) || loadedItems.length > 0;

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (busy) return;
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length === 0) return;

    if (dropped.length > 1 && onFiles) {
      const { valid, rejectedCount } = acceptFiles
        ? acceptFiles(dropped)
        : { valid: dropped.filter(accept), rejectedCount: dropped.filter((f) => !accept(f)).length };

      if (valid.length === 0) {
        setError(rejectMessage);
        return;
      }
      setError(rejectedCount > 0 ? `${rejectedCount} arquivo(s) ignorado(s) por formato inválido.` : null);
      onFiles(valid);
      return;
    }

    const file = dropped[0];
    if (!accept(file)) {
      setError(rejectMessage);
      return;
    }
    setError(null);
    if (onFiles) onFiles([file]);
    else onFile(file);
  };

  const stateClass = busy
    ? 'border-ink/40 opacity-80'
    : dragging
    ? 'border-ink bg-sunken'
    : hasLoaded
    ? 'border-line-strong'
    : 'border-dashed border-line-strong hover:border-ink';

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!busy) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={handleDrop}
      className={`w-full rounded-xl border bg-paper p-4 transition-colors duration-200 ${stateClass}`}
    >
      <button
        type="button"
        disabled={busy}
        aria-label={`${title}. ${hint}`}
        onClick={() => {
          setError(null);
          onBrowse();
        }}
        className="w-full flex items-center gap-3 text-left rounded-lg disabled:cursor-wait"
      >
        <span className="w-10 h-10 rounded-lg bg-white border border-line text-ink flex items-center justify-center shrink-0">
          {busy ? <RefreshCw size={17} className="animate-spin" /> : icon}
        </span>
        <span className="min-w-0">
          <span className="block text-[15.5px] font-medium tracking-[-0.015em] leading-[1.25] text-ink">
            {busy ? busyLabel : dragging ? 'Solte os arquivos aqui' : title}
          </span>
          <span className="block text-[12.5px] text-mute mt-0.5 truncate">{hint}</span>
        </span>
      </button>

      {!busy && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {loadedItems.length > 0 ? (
            <>
              <CheckCircle2 size={16} className="text-pass shrink-0 mr-0.5" aria-hidden="true" />
              {loadedItems.slice(0, 4).map((item) => (
                <span
                  key={item.id}
                  className="inline-flex items-center gap-1 bg-white border border-line rounded-md pl-2.5 pr-1 py-0.5 text-[12px] text-ink max-w-[200px]"
                >
                  <span className="truncate">{item.name}</span>
                  {onRemoveItem && (
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label={`Remover ${item.name}`}
                      className="w-5 h-5 rounded flex items-center justify-center text-faint hover:bg-sunken hover:text-ink transition-colors shrink-0"
                    >
                      <X size={12} />
                    </button>
                  )}
                </span>
              ))}
              {loadedItems.length > 4 && (
                <span className="font-mono text-[11.5px] text-mute px-1.5 tabular-nums">+{loadedItems.length - 4}</span>
              )}
              <span className="text-[12px] text-faint ml-1">· clique acima para adicionar</span>
            </>
          ) : loadedLabel ? (
            <>
              <CheckCircle2 size={16} className="text-pass shrink-0" aria-hidden="true" />
              <span className="bg-white border border-line rounded-md px-2.5 py-0.5 text-[12px] text-ink truncate max-w-full">
                {loadedLabel}
              </span>
              <span className="text-[12px] text-faint">· clique acima para trocar</span>
            </>
          ) : (
            <span className="font-mono text-[11.5px] text-faint">
              Clique ou arraste {onFiles ? 'as imagens' : 'o arquivo'} aqui
            </span>
          )}
        </div>
      )}

      {error && !busy && (
        <div role="alert" className="mt-2 flex items-center gap-1.5 text-[12.5px] text-fail font-medium">
          <AlertTriangle size={14} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
