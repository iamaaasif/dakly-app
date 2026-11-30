import {
  Globe,
  Image as ImageIcon,
  MessageCircle,
  MoreVertical,
  Share2,
  ThumbsUp,
} from 'lucide-react';
import Image from 'next/image';

import { initialsOf } from '@/lib/initials';

type WizardPreviewProps = {
  pageName: string;
  text: string;
  photo: { url: string } | undefined;
  whenLabel: string;
};

// Every step shows the same Page card, so the owner sees the post take shape.
export function WizardPreview({ pageName, text, photo, whenLabel }: WizardPreviewProps) {
  return (
    <aside
      aria-label="Live preview"
      className="rounded-2xl border border-border bg-surface p-6 md:p-12"
    >
      <p className="mb-5 flex items-center gap-2 text-xs font-semibold tracking-wider text-text-secondary uppercase">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-success" /> Live preview
      </p>
      <article className="shadow-sm rounded-xl mx-auto max-w-[400px] overflow-hidden border border-border bg-surface">
        <header className="flex items-center gap-3 p-3">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-inverse text-sm font-semibold text-on-primary"
          >
            {initialsOf(pageName)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{pageName}</p>
            <p className="flex items-center gap-1 text-xs text-text-muted">
              {whenLabel} · <Globe aria-hidden="true" size={12} strokeWidth={1.75} />
            </p>
          </div>
          <MoreVertical aria-hidden="true" size={16} className="text-text-subtle" />
        </header>
        <PreviewBody text={text} photo={photo} />
        <footer className="mx-3 flex justify-around border-t border-border py-3 text-sm font-medium text-text-secondary">
          <span className="flex items-center gap-1.5">
            <ThumbsUp aria-hidden="true" size={16} strokeWidth={1.75} /> Like
          </span>
          <span className="flex items-center gap-1.5">
            <MessageCircle aria-hidden="true" size={16} strokeWidth={1.75} /> Comment
          </span>
          <span className="flex items-center gap-1.5">
            <Share2 aria-hidden="true" size={16} strokeWidth={1.75} /> Share
          </span>
        </footer>
      </article>
      <p className="mt-5 text-center text-xs text-text-muted">
        Exactly how it will look on your Page. Every change updates here.
      </p>
    </aside>
  );
}

function PreviewBody({ text, photo }: Pick<WizardPreviewProps, 'text' | 'photo'>) {
  return (
    <>
      <p
        className={`px-3 pb-3 text-sm wrap-anywhere whitespace-pre-wrap ${text ? '' : 'text-text-muted'}`}
      >
        {text || 'Your post text will appear here.'}
      </p>
      {photo ? (
        <Image
          src={photo.url}
          alt=""
          width={480}
          height={480}
          unoptimized
          className="aspect-square w-full object-cover"
        />
      ) : (
        <div className="grid aspect-square place-items-center bg-background text-center text-xs text-text-muted">
          <span className="grid justify-items-center gap-2">
            <ImageIcon aria-hidden="true" size={20} strokeWidth={1.75} />
            Your picture will appear here
          </span>
        </div>
      )}
    </>
  );
}
