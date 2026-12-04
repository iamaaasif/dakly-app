'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';

import type { Announcement, AnnouncementsPage } from '@dakly/contracts/admin-announcements';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';

import { useAnnouncementPlans } from './announcement-audience-fields';
import { CancelAnnouncementForm } from './cancel-announcement-form';
import { ScheduleAnnouncementForm } from './schedule-announcement-form';
import { adminApi } from '@/lib/api-client';
import { formatDate } from '@/lib/format-date';

const queryKey = ['admin-announcements'] as const;

export function AnnouncementsScreen() {
  const client = useQueryClient();
  const [schedule, setSchedule] = useState(false);
  const [cancel, setCancel] = useState<Announcement | null>(null);
  const [status, setStatus] = useState('');

  function saved(message: string) {
    setSchedule(false);
    setCancel(null);
    setStatus(message);
    void client.invalidateQueries({ queryKey });
  }

  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4">
      <Link href="/" className="inline-flex min-h-10 items-center text-action underline">
        Staff home
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Announcements</h1>
        <Button onClick={() => setSchedule(true)}>New announcement</Button>
      </div>
      <p role="status" className={status ? 'text-success' : 'sr-only'}>
        {status}
      </p>
      <AnnouncementList onCancel={setCancel} />
      {schedule ? (
        <ScheduleAnnouncementForm
          onClose={() => setSchedule(false)}
          onSaved={() => saved('Announcement scheduled.')}
        />
      ) : null}
      {cancel ? (
        <CancelAnnouncementForm
          announcement={cancel}
          onClose={() => setCancel(null)}
          onSaved={() => saved('Announcement cancelled.')}
        />
      ) : null}
    </main>
  );
}

function AnnouncementList({ onCancel }: { onCancel: (announcement: Announcement) => void }) {
  const cursor = useSearchParams().get('cursor');
  const result = useQuery({
    queryKey: [...queryKey, cursor],
    queryFn: () =>
      adminApi<AnnouncementsPage>(
        cursor ? `announcements?cursor=${encodeURIComponent(cursor)}` : 'announcements',
      ),
  });
  if (result.isPending) return <p role="status">Loading announcements…</p>;
  if (result.isError) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-danger">
          {result.error.message}
        </p>
        <Button variant="secondary" onClick={() => result.refetch()}>
          Retry announcements
        </Button>
        {cursor ? <AnnouncementPages cursor={cursor} nextCursor={null} /> : null}
      </div>
    );
  }
  const { items, nextCursor } = result.data;
  return (
    <>
      {items.length ? (
        <ul className="space-y-3">
          {items.map((announcement) => (
            <AnnouncementCard
              key={announcement.id}
              announcement={announcement}
              onCancel={onCancel}
            />
          ))}
        </ul>
      ) : (
        <p>No announcements on this page.</p>
      )}
      <AnnouncementPages cursor={cursor} nextCursor={nextCursor} />
    </>
  );
}

function AnnouncementPages({
  cursor,
  nextCursor,
}: {
  cursor: string | null;
  nextCursor: string | null;
}) {
  if (!cursor && !nextCursor) return null;
  return (
    <nav aria-label="Announcement pages" className="flex flex-wrap gap-4">
      {cursor ? (
        <Link href="/announcements" className="text-action underline">
          First page
        </Link>
      ) : null}
      {nextCursor ? (
        <Link
          href={`/announcements?cursor=${encodeURIComponent(nextCursor)}`}
          className="text-action underline"
        >
          Next page
        </Link>
      ) : null}
    </nav>
  );
}

function AnnouncementCard({
  announcement,
  onCancel,
}: {
  announcement: Announcement;
  onCancel: (announcement: Announcement) => void;
}) {
  const { audience, bangla, english, startsAt, endsAt, cancelledAt } = announcement;
  return (
    <li className="space-y-3 rounded-lg border border-border bg-surface p-4 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1 wrap-anywhere">
          <h2 className="font-semibold">{english.title}</h2>
          <p lang="bn">{bangla.title}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge>{announcement.kind === 'maintenance' ? 'Maintenance' : 'Announcement'}</Badge>
          <Badge>{announcement.display === 'banner' ? 'Banner' : 'Modal'}</Badge>
          {cancelledAt ? <Badge>Cancelled</Badge> : null}
        </div>
      </div>
      <dl className="grid gap-2 text-sm sm:grid-cols-3">
        <div>
          <dt className="text-text-muted">Audience</dt>
          <dd className="wrap-anywhere">
            <AudienceLabel audience={audience} />
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Starts</dt>
          <dd>
            <time dateTime={startsAt}>{formatDate(startsAt)}</time>
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">Ends</dt>
          <dd>
            <time dateTime={endsAt}>{formatDate(endsAt)}</time>
          </dd>
        </div>
      </dl>
      <details className="space-y-2 text-sm">
        <summary className="cursor-pointer text-action">View messages</summary>
        <p className="wrap-anywhere whitespace-pre-wrap">{english.body}</p>
        <p lang="bn" className="wrap-anywhere whitespace-pre-wrap">
          {bangla.body}
        </p>
      </details>
      {!cancelledAt ? (
        <Button variant="secondary" onClick={() => onCancel(announcement)}>
          Cancel announcement
        </Button>
      ) : null}
    </li>
  );
}

function AudienceLabel({ audience }: { audience: Announcement['audience'] }) {
  if (audience.kind === 'all') return 'All shops';
  if (audience.kind === 'plan') return <PlanName id={audience.planId} />;
  return `Selected shops (${audience.storeIds.length})`;
}

function PlanName({ id }: { id: string }) {
  const choices = useAnnouncementPlans();
  return choices.data?.plans.find((plan) => plan.id === id)?.name ?? id;
}
