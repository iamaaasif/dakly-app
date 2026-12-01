import {
  Globe,
  Heart,
  Image as ImageIcon,
  MessageCircle,
  MoreVertical,
  Send,
  Share2,
  ThumbsUp,
} from 'lucide-react';
import Image from 'next/image';

import type { usePostPreview } from '../post-editor/use-post-preview';
import { initialsOf } from '@/lib/initials';

type Photo = { url: string } | undefined;

type WizardPreviewProps = {
  preview: ReturnType<typeof usePostPreview>;
  firstComment: string | null;
};

// Every step shows the post as it will look, one card for each network chosen.
export function WizardPreview({ preview, firstComment }: WizardPreviewProps) {
  const hasInstagram = preview.networks.includes('instagram');
  const hasFacebook = preview.networks.includes('facebook_page') || !hasInstagram;
  const photo = preview.photos[0];
  return (
    <aside
      aria-label="Live preview"
      className="rounded-2xl border border-border bg-surface p-6 md:p-12"
    >
      <p className="mb-5 flex items-center gap-2 text-xs font-semibold tracking-wider text-text-secondary uppercase">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-success" /> Live preview
      </p>
      <div className="space-y-6">
        {hasFacebook && (
          <FacebookCard
            pageName={preview.accountName('facebook_page')}
            text={preview.caption('facebook_page')}
            photo={photo}
            whenLabel="Just now"
          />
        )}
        {hasInstagram && (
          <InstagramCard
            username={preview.accountName('instagram')}
            text={preview.caption('instagram')}
            firstComment={firstComment}
            photo={photo}
          />
        )}
      </div>
      <p className="mt-5 text-center text-xs text-text-muted">
        {previewNote(hasFacebook, hasInstagram)}
      </p>
    </aside>
  );
}

function previewNote(facebook: boolean, instagram: boolean) {
  const where = [facebook && 'your Page', instagram && 'your Instagram account']
    .filter(Boolean)
    .join(' and ');
  return `Exactly how it will look on ${where}. Every change updates here.`;
}

type FacebookCardProps = { pageName: string; text: string; photo: Photo; whenLabel: string };

function FacebookCard({ pageName, text, photo, whenLabel }: FacebookCardProps) {
  return (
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
  );
}

type InstagramCardProps = {
  username: string;
  text: string;
  firstComment: string | null;
  photo: Photo;
};

function InstagramCard({ username, text, firstComment, photo }: InstagramCardProps) {
  return (
    <article
      aria-label="Instagram preview"
      className="shadow-sm rounded-xl mx-auto max-w-[400px] overflow-hidden border border-border bg-surface"
    >
      <header className="flex items-center gap-3 p-3">
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-full bg-instagram text-xs font-semibold text-on-primary"
        >
          {initialsOf(username)}
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-semibold">{username}</p>
        <MoreVertical aria-hidden="true" size={16} className="text-text-subtle" />
      </header>
      <Picture photo={photo} />
      <div className="flex gap-4 p-3 text-text-secondary">
        <Heart aria-hidden="true" size={20} strokeWidth={1.75} />
        <MessageCircle aria-hidden="true" size={20} strokeWidth={1.75} />
        <Send aria-hidden="true" size={20} strokeWidth={1.75} />
      </div>
      <p
        className={`px-3 pb-3 text-sm wrap-anywhere whitespace-pre-wrap ${text ? '' : 'text-text-muted'}`}
      >
        {text ? (
          <>
            <span className="font-semibold">{username}</span> {text}
          </>
        ) : (
          'Your post text will appear here.'
        )}
      </p>
      {firstComment && (
        <p className="border-t border-border px-3 py-2 text-sm wrap-anywhere whitespace-pre-wrap">
          <span className="font-semibold">{username}</span> {firstComment}
        </p>
      )}
    </article>
  );
}

function PreviewBody({ text, photo }: { text: string; photo: Photo }) {
  return (
    <>
      <p
        className={`px-3 pb-3 text-sm wrap-anywhere whitespace-pre-wrap ${text ? '' : 'text-text-muted'}`}
      >
        {text || 'Your post text will appear here.'}
      </p>
      <Picture photo={photo} />
    </>
  );
}

function Picture({ photo }: { photo: Photo }) {
  return (
    <>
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
