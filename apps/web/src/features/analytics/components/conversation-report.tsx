'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { Bell, ChartNoAxesCombined, CircleCheck, Clock, Inbox } from 'lucide-react';

import { analyticsViewSchema } from '@dakly/contracts/analytics';
import type { ConversationCountsResponse } from '@dakly/contracts/chats';
import { formatCount } from '@dakly/contracts/money';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { AnalyticsTabs } from './analytics-tabs';

const view = analyticsViewSchema.parse({});
const queueMetrics = [
  { key: 'needsYou', label: 'Needs your team', icon: Inbox, tone: 'bg-warning-soft text-warning' },
  { key: 'unread', label: 'Unread chats', icon: Bell, tone: 'bg-primary-soft text-action' },
  { key: 'snoozed', label: 'Snoozed chats', icon: Clock, tone: 'bg-info-soft text-info' },
  {
    key: 'resolved',
    label: 'Resolved chats',
    icon: CircleCheck,
    tone: 'bg-success-soft text-success',
  },
] as const;

type Queue = UseQueryResult<ConversationCountsResponse>;

export function ConversationReport({ queue }: { queue?: Queue }) {
  return (
    <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <header className="rounded-lg border border-border bg-surface p-4 sm:p-5">
        <h1 className="text-xl font-bold tracking-tight">Reports</h1>
        <p className="mt-1 text-text-muted">
          See what needs attention in your chats and review your shop’s performance.
        </p>
      </header>
      <AnalyticsTabs view={view} chats />
      {queue && <ConversationQueue queue={queue} />}
      {/* TODO(backend): Provide historical conversation metrics and channel filters. */}
      <Card className="flex min-h-48 flex-col items-center justify-center gap-2 p-6 text-center">
        <span className="mb-1 grid size-10 place-items-center rounded-lg bg-primary-soft text-action">
          <ChartNoAxesCombined size={20} aria-hidden="true" />
        </span>
        <h2 className="text-md font-semibold">Conversation trends</h2>
        <p className="max-w-md text-sm text-text-muted">
          Historical reply times, comment activity and team performance aren’t available in Reports
          yet.
        </p>
      </Card>
    </main>
  );
}

function ConversationQueue({ queue }: { queue: Queue }) {
  const data = queue.data;

  return (
    <section aria-labelledby="conversation-queue" className="space-y-3">
      <div>
        <h2 id="conversation-queue" className="text-md font-semibold">
          Inbox now
        </h2>
        <p className="text-sm text-text-muted">Current chats across all connected channels.</p>
      </div>
      {queue.error && (
        <QueryError
          message={queue.error.message}
          onRetry={() => queue.refetch()}
          retryLabel="Retry inbox counts"
        />
      )}
      {!data && queue.isPending && (
        <div role="status">
          <span className="sr-only">Loading inbox counts</span>
          <Skeleton className="h-28 w-full" />
        </div>
      )}
      {data && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {queueMetrics.map(({ key, label, icon: Icon, tone }) => (
            <Card key={key} className="flex min-w-0 items-center gap-3 p-4">
              <span className={`grid size-9 shrink-0 place-items-center rounded-md ${tone}`}>
                <Icon size={18} aria-hidden="true" />
              </span>
              <div>
                <h3 className="text-sm font-medium">{label}</h3>
                <p className="text-lg font-bold tabular-nums">{formatCount(data[key])}</p>
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
