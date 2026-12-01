import { Loader2, Upload } from 'lucide-react';
import Image from 'next/image';
import { useRef } from 'react';

import {
  postPictureContentUnits,
  postPictureStyles,
  type PostPictureStyle,
} from '@dakly/contracts/post-picture';
import { cn } from '@dakly/ui/cn';

import { useUploadPostPhoto } from '../../api/upload-post-photo';
import type { usePictureDrawing } from './use-picture-drawing';

const styleLabels: Record<PostPictureStyle, string> = {
  clean: 'Clean',
  bold: 'Bold',
  sale: 'Sale',
  festive: 'Festive',
};

// Shown until a style is drawn, so the owner can see what each one will feel like.
const styleSwatches: Record<PostPictureStyle, string> = {
  clean: 'bg-surface-muted text-text-secondary',
  bold: 'bg-inverse text-on-primary',
  sale: 'bg-primary text-on-primary',
  festive: 'bg-success text-on-primary',
};

type PictureStyleGridProps = {
  drawing: ReturnType<typeof usePictureDrawing>;
  onUploadError: (message: string | null) => void;
};

export function PictureStyleGrid({ drawing, onUploadError }: PictureStyleGridProps) {
  const { selected, drawn, drawingStyle, productId } = drawing;
  return (
    <section aria-labelledby="designed-heading" className="space-y-3">
      <h3 id="designed-heading" className="text-sm font-semibold md:text-base">
        Dakly AI designed these for your post
      </h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {postPictureStyles.map((style) => (
          <Tile
            key={style}
            label={styleLabels[style]}
            picked={selected === style}
            disabled={!productId || drawing.pending}
            onClick={() => drawing.choose(style)}
          >
            {drawn[style] ? (
              <Thumbnail url={drawn[style].url} />
            ) : (
              <span
                className={cn(
                  'grid size-full place-items-center px-2 text-center text-xs font-medium',
                  styleSwatches[style],
                )}
              >
                Tap to draw · {postPictureContentUnits} credits
              </span>
            )}
            {drawingStyle === style && <Drawing />}
          </Tile>
        ))}
      </div>
      <OwnPhoto drawing={drawing} onError={onUploadError} />
    </section>
  );
}

function Thumbnail({ url }: { url: string }) {
  return (
    <Image
      src={url}
      alt=""
      width={240}
      height={240}
      unoptimized
      className="size-full object-cover"
    />
  );
}

function Drawing() {
  return (
    <span
      role="status"
      className="absolute inset-0 grid place-items-center bg-surface/70 text-xs font-medium"
    >
      <Loader2 aria-hidden="true" size={20} className="animate-spin" />
      <span className="sr-only">Dakly AI is drawing</span>
    </span>
  );
}

type TileProps = {
  label: string;
  picked: boolean;
  disabled?: boolean;
  dashed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
};

function Tile({ label, picked, disabled, dashed, onClick, children }: TileProps) {
  return (
    <div className="space-y-2">
      <button
        type="button"
        aria-pressed={picked}
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'rounded-xl relative block aspect-square w-full overflow-hidden border-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-60',
          dashed ? 'border-dashed border-input-border bg-surface' : 'border-transparent',
          picked && 'border-inverse ring-2 ring-inverse ring-offset-2 ring-offset-background',
        )}
      >
        {children}
      </button>
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

function OwnPhoto({
  drawing,
  onError,
}: {
  drawing: PictureStyleGridProps['drawing'];
  onError: (message: string | null) => void;
}) {
  const chooser = useRef<HTMLInputElement>(null);
  const upload = useUploadPostPhoto();
  const { own, selected } = drawing;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Tile
        label="My own photo"
        picked={selected === 'own'}
        dashed
        disabled={upload.isPending}
        onClick={() =>
          own && selected !== 'own' ? drawing.chooseOwn(own) : chooser.current?.click()
        }
      >
        {own && selected === 'own' ? (
          <Thumbnail url={own.url} />
        ) : (
          <span className="flex size-full flex-col items-center justify-center gap-2 text-sm font-medium">
            <Upload aria-hidden="true" size={18} strokeWidth={1.75} />
            {upload.isPending ? 'Uploading…' : 'Upload'}
          </span>
        )}
      </Tile>
      <input
        ref={chooser}
        type="file"
        aria-label="Photo file"
        className="sr-only"
        tabIndex={-1}
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          onError(null);
          upload.mutate(file, {
            onSuccess: drawing.chooseOwn,
            onError: (error) => onError(error.message),
          });
        }}
      />
    </div>
  );
}
