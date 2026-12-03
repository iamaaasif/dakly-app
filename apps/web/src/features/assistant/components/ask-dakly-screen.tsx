'use client';
import { useState } from 'react';

import {
  assistantThreadIdSchema,
  type AssistantSavedMessage,
  type AssistantThread,
} from '@dakly/contracts/assistant';
import { Button } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';

import { useAssistantMessages, useAssistantThreads } from '../api/ask-dakly';
import { AskDaklyPanel, type Turn } from './ask-dakly-panel';
import { useSessionContext } from '@/lib/session-context';
import { changeUrl, useUrlQuery } from '@/lib/use-url-query';

function parseAddress(raw: Record<string, unknown>) {
  const parsed = assistantThreadIdSchema.safeParse(raw.thread);
  return { threadId: parsed.success ? parsed.data : null };
}

function threadHref(threadId: string | null) {
  return threadId ? `/ask-dakly?thread=${encodeURIComponent(threadId)}` : '/ask-dakly';
}

function toTurn({
  role,
  text,
  sources,
  restricted,
  productDraft,
  productReview,
}: AssistantSavedMessage): Turn {
  if (role === 'user') return { role, text };
  return {
    role,
    text,
    sources,
    proposal: !restricted && productDraft ? { kind: 'draft', draft: productDraft } : undefined,
    productReview: restricted ? undefined : productReview,
  };
}

export function AskDaklyScreen({ initialThread }: { initialThread: unknown }) {
  const { data } = useSessionContext();
  if (!data?.currentStore) return null;
  return (
    <HistoryWorkspace
      initialThread={initialThread}
      key={`${data.currentStore.storeId}:${data.contextTag}`}
    />
  );
}

function HistoryWorkspace({ initialThread }: { initialThread: unknown }) {
  const { threadId } = useUrlQuery(parseAddress({ thread: initialThread }), parseAddress);
  const [credits, setCredits] = useState<number>();
  return (
    <section
      aria-label="Ask Dakly AI"
      className="mx-auto grid max-w-6xl items-start gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,3fr)] lg:p-6"
    >
      <ThreadList threadId={threadId} onSelect={(next) => changeUrl(threadHref(next))} />
      <SavedConversation
        key={threadId ?? 'new'}
        threadId={threadId}
        credits={credits}
        onAnswer={(next, remaining) => {
          if (remaining !== undefined) setCredits(remaining);
          changeUrl(threadHref(next), 'replace');
        }}
      />
    </section>
  );
}

function SavedConversation({
  threadId,
  credits,
  onAnswer,
}: {
  threadId: string | null;
  credits?: number;
  onAnswer: (id: string, credits?: number) => void;
}) {
  const messages = useAssistantMessages(threadId);
  const [live, setLive] = useState<Turn[]>();
  if (threadId && messages.isPending)
    return (
      <p role="status" className="text-sm text-text-muted">
        Loading conversation…
      </p>
    );
  if (messages.isError)
    return (
      <p role="alert" className="text-sm text-danger">
        {messages.error.message}
      </p>
    );
  const previous = messages.data?.pages
    .slice()
    .reverse()
    .flatMap(({ items }) => items.map(toTurn));
  return (
    <div className="min-w-0 space-y-2">
      {messages.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          loading={messages.isFetchingNextPage}
          onClick={() => {
            setLive(undefined);
            void messages.fetchNextPage();
          }}
        >
          Earlier messages
        </Button>
      )}
      <AskDaklyPanel
        fullView
        threadId={threadId ?? undefined}
        initialCredits={credits}
        turns={live ?? previous ?? []}
        onTurns={setLive}
        onThreadId={onAnswer}
      />
    </div>
  );
}

function ThreadList({
  threadId,
  onSelect,
}: {
  threadId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const history = useAssistantThreads();
  const items = history.data?.pages.flatMap(({ items }) => items) ?? [];
  return (
    <section
      aria-label="Conversation history"
      className="space-y-3 rounded-lg border border-border bg-surface p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">History</h2>
        <Button variant="secondary" size="sm" onClick={() => onSelect(null)}>
          New conversation
        </Button>
      </div>
      {history.isPending && (
        <p role="status" className="text-sm text-text-muted">
          Loading conversations…
        </p>
      )}
      {history.isError && (
        <p role="alert" className="text-sm text-danger">
          {history.error.message}
        </p>
      )}
      {history.isSuccess && items.length === 0 && (
        <p className="text-sm text-text-muted">No saved conversations yet.</p>
      )}
      <ul className="max-h-52 space-y-1 overflow-y-auto lg:max-h-[min(60dvh,36rem)]">
        {items.map((thread) => (
          <ThreadEntry
            key={thread.id}
            thread={thread}
            selected={thread.id === threadId}
            onSelect={onSelect}
          />
        ))}
      </ul>
      {history.hasNextPage && (
        <Button
          variant="secondary"
          size="sm"
          loading={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        >
          Older conversations
        </Button>
      )}
    </section>
  );
}

function ThreadEntry({
  thread,
  selected,
  onSelect,
}: {
  thread: AssistantThread;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <li>
      <Button
        variant="link"
        aria-current={selected ? 'true' : undefined}
        onClick={() => onSelect(thread.id)}
        className={cn(
          'w-full justify-start px-3 text-left text-sm text-text hover:bg-surface-muted hover:no-underline',
          selected && 'bg-primary-soft text-action',
        )}
      >
        <span className="min-w-0 truncate">{thread.title}</span>
      </Button>
    </li>
  );
}
