import { Upload } from 'lucide-react';
import { useRef, useState } from 'react';

import { cn } from '@dakly/ui/cn';

type KnowledgeFileDropProps = {
  label: string;
  accept: string;
  limit: string;
  file: File | null;
  onFile: (file: File) => void;
};

export function KnowledgeFileDrop({ label, accept, limit, file, onFile }: KnowledgeFileDropProps) {
  const picker = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <>
      <input
        ref={picker}
        type="file"
        hidden
        aria-label={label}
        accept={accept}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          event.target.value = '';
          if (chosen) onFile(chosen);
        }}
      />
      <button
        type="button"
        onClick={() => picker.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          const dropped = event.dataTransfer.files[0];
          if (dropped) onFile(dropped);
        }}
        className={cn(
          'flex h-48 w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-primary/40 bg-primary-soft/60 px-4 text-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          over && 'bg-primary-soft',
        )}
      >
        <Upload aria-hidden="true" size={18} strokeWidth={1.75} className="text-text-muted" />
        <span className="text-md font-medium">
          {file ? file.name : 'Click or drag files to upload'}
        </span>
        <span className="text-sm text-text-muted">{limit}</span>
      </button>
    </>
  );
}
