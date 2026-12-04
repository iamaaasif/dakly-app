'use client';

import { useQuery } from '@tanstack/react-query';
import { useContext, useEffect, useState } from 'react';

import type {
  ShopAnnouncement,
  ShopAnnouncements as AnnouncementsResponse,
} from '@dakly/contracts/shop-announcements';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';

import { visibleAnnouncements } from './visible-announcements';
import { SessionInteraction } from '@/components/session-interaction';
import { useSessionContext } from '@/lib/session-context';
import { useStoreRequest } from '@/lib/store-request';

type Language = 'english' | 'bangla';

const noAnnouncements: ShopAnnouncement[] = [];

export function ShopAnnouncements() {
  const blocked = useContext(SessionInteraction);
  const hasStore = Boolean(useSessionContext().data?.currentStore);
  const { request, contextTag } = useStoreRequest();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [language, setLanguage] = useState<Language>('english');
  const [now, setNow] = useState(Date.now);
  const query = useQuery({
    queryKey: ['shop-announcements', contextTag],
    queryFn: ({ signal }) => request<AnnouncementsResponse>('/announcements', { signal }),
    enabled: Boolean(contextTag) && hasStore && !blocked,
    refetchInterval: 60_000,
  });
  const items = query.data?.items ?? noAnnouncements;
  useEffect(() => {
    const current = Date.now();
    const nextEnd = Math.min(
      ...items.map((item) => Date.parse(item.endsAt)).filter((end) => end > current),
    );
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Number.isFinite(nextEnd) ? Math.min(60_000, nextEnd - current) : 60_000,
    );
    return () => window.clearTimeout(timer);
  }, [items, now]);
  useEffect(() => {
    if (document.documentElement.lang.toLowerCase().startsWith('bn')) setLanguage('bangla');
  }, []);

  const { banners, modal } = visibleAnnouncements(
    items,
    dismissed,
    Math.max(now, query.dataUpdatedAt),
  );
  if (!hasStore || blocked || (!banners.length && !modal)) return null;

  return (
    <AnnouncementNotices
      banners={banners}
      modal={modal}
      language={language}
      onToggle={() => setLanguage(language === 'english' ? 'bangla' : 'english')}
      onDismiss={(id) => setDismissed((previous) => new Set([...previous, id]))}
    />
  );
}

function AnnouncementNotices({
  banners,
  modal,
  language,
  onToggle,
  onDismiss,
}: ReturnType<typeof visibleAnnouncements> & {
  language: Language;
  onToggle: () => void;
  onDismiss: (id: string) => void;
}) {
  const toggle = (
    <Button variant="secondary" onClick={onToggle}>
      {language === 'english' ? 'বাংলা' : 'English'}
    </Button>
  );
  const lang = language === 'bangla' ? 'bn' : 'en';
  return (
    <section className="shrink-0 space-y-2 px-4 pt-3" aria-label="Shop announcements">
      {banners.map((item) => (
        <article
          key={item.id}
          className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-border bg-surface-muted p-3"
        >
          <div lang={lang} className="min-w-0 wrap-anywhere">
            <h2 className="font-semibold">{item[language].title}</h2>
            <p className="whitespace-pre-wrap">{item[language].body}</p>
          </div>
          {toggle}
        </article>
      ))}
      {modal ? (
        <Dialog
          key={modal.id}
          open
          title={modal[language].title}
          onClose={() => onDismiss(modal.id)}
        >
          <p lang={lang} className="mb-4 wrap-anywhere whitespace-pre-wrap">
            {modal[language].body}
          </p>
          {toggle}
        </Dialog>
      ) : null}
    </section>
  );
}
