'use client';
import { ArrowLeft, UserRound } from 'lucide-react';
import Link from 'next/link';
import { type UIEvent, useEffect, useLayoutEffect, useRef } from 'react';

import type { ConversationResponse } from '@dakly/contracts/chats';
import { Badge } from '@dakly/ui/badge';
import { Button, buttonVariants } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import {
  useConversation,
  useConversationMessages,
  useMarkConversationRead,
} from '../api/conversation-thread';
import { chatsHref, type ChatScreenQuery } from '../chat-filters';
import { contactDisplayName } from '../contact-name';
import { conversationReplyMaxLength, useComposerDrafts } from '../hooks/use-composer-drafts';
import { replyWindow } from '../reply-window';
import { ChatComposer } from './chat-composer';
import { ConversationActions } from './conversation-actions';
import { ConversationMoreMenu } from './conversation-more-menu';
import { CustomerPanel } from './customer-panel';
import { MessageBubble } from './message-bubble';
import { ResponderBanner } from './responder-banner';
import { ChannelLogo } from '@/components/channel-logo';
import { initialsOf } from '@/lib/initials';
import { useSessionContext } from '@/lib/session-context';
import { changeUrl } from '@/lib/use-url-query';

const channelNames: Record<ConversationResponse['channel'], string> = {
  messenger: 'Messenger',
  instagram: 'Instagram',
  whatsapp: 'WhatsApp',
  website: 'Website',
};

export function ConversationPanel({ query, id }: { query: ChatScreenQuery; id: string }) {
  const conversation = useConversation(id);
  const messages = useConversationMessages(id);
  const markRead = useMarkConversationRead();
  const composer = useComposerDrafts(id, conversation.data);
  const canEdit = Boolean(useSessionContext().data?.currentStore?.canEditChats);
  const unread = conversation.data?.unreadCount ?? 0;
  const { mutate: read } = markRead;
  // A failed save puts the number back; asking again for the same number would loop.
  const asked = useRef('');
  useEffect(() => {
    if (unread === 0 || asked.current === `${id}:${unread}`) return;
    asked.current = `${id}:${unread}`;
    read(id);
  }, [id, unread, read]);

  function draftMissingDetails(text: string) {
    const previous = composer.replyText.trimEnd();
    const alreadyIncluded = previous === text || previous.endsWith('\n\n' + text);
    const draft = previous && !alreadyIncluded ? previous + '\n\n' + text : previous || text;
    if (draft.length > conversationReplyMaxLength) return false;
    composer.changeDraft('reply', () => draft);
    composer.setMode('reply');
    if (query.panel) changeUrl(chatsHref({ ...query, panel: undefined }), 'replace');
    return true;
  }

  return (
    <>
      <section
        aria-label="Conversation"
        className={cn(
          'col-start-1 row-start-2 min-h-0 min-w-0 flex-col border-border bg-surface-muted lg:col-start-2 lg:border-l',
          query.panel ? 'hidden xl:flex' : 'flex',
        )}
      >
        <ConversationTopBar query={query} conversation={conversation.data} canEdit={canEdit} />
        <ConversationContent
          conversation={conversation}
          messages={messages}
          panel={query.panel}
          canEdit={canEdit}
          composer={composer}
        />
      </section>
      {conversation.data ? (
        <CustomerPanel
          conversation={conversation.data}
          query={query}
          onAskMissing={
            canEdit && composer.replyOpen && !composer.sendReply.isPending
              ? draftMissingDetails
              : undefined
          }
        />
      ) : null}
    </>
  );
}

type Composer = ReturnType<typeof useComposerDrafts>;

function ConversationContent({
  conversation,
  messages,
  panel,
  canEdit,
  composer,
}: MessageListProps & {
  conversation: ReturnType<typeof useConversation>;
  canEdit: boolean;
  composer: Composer;
}) {
  if (conversation.error)
    return (
      <div className="p-3">
        <QueryError
          message={conversation.error.message}
          onRetry={() => void conversation.refetch()}
          retryLabel="Retry chat"
        />
      </div>
    );
  if (!conversation.data) return <MessageList panel={panel} messages={messages} />;
  return (
    <ConversationThread
      conversation={conversation.data}
      messages={messages}
      panel={panel}
      canEdit={canEdit}
      composer={composer}
    />
  );
}

function ConversationThread({
  conversation,
  messages,
  panel,
  canEdit,
  composer,
}: MessageListProps & {
  conversation: ConversationResponse;
  canEdit: boolean;
  composer: Composer;
}) {
  return (
    <>
      <ResponderBanner conversation={conversation} canEdit={canEdit} />
      <MessageList
        panel={panel}
        messages={messages}
        onQuote={
          canEdit && composer.replyOpen && !composer.sendReply.isPending
            ? composer.quoteReply
            : undefined
        }
      />
      <ChatComposer conversation={conversation} canEdit={canEdit} composer={composer} />
    </>
  );
}

function ConversationTopBar({
  query,
  conversation,
  canEdit,
}: {
  query: ChatScreenQuery;
  conversation: ConversationResponse | undefined;
  canEdit: boolean;
}) {
  return (
    // Label and Remind me drop their words when the chat column is narrow, so the actions keep one row.
    <div className="@container flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-surface px-3 py-2">
      <Link
        href={chatsHref({ ...query, chat: undefined })}
        aria-label="Back to chats"
        className="inline-flex size-10 items-center justify-center rounded-md hover:bg-surface-muted max-md:size-11 lg:hidden"
      >
        <ArrowLeft aria-hidden="true" size={18} strokeWidth={1.75} />
      </Link>
      {conversation ? <ConversationHeader conversation={conversation} /> : null}
      <Link
        href={chatsHref({ ...query, panel: 'customer' })}
        className={buttonVariants({
          variant: 'secondary',
          size: 'sm',
          className: 'shrink-0 max-md:min-w-11 max-md:px-0 xl:hidden',
        })}
      >
        <UserRound aria-hidden="true" size={16} strokeWidth={1.75} className="md:hidden" />
        <span className="max-md:sr-only">Customer</span>
      </Link>
      {conversation ? (
        <div className="ml-auto min-w-0 empty:hidden">
          {canEdit ? (
            <ConversationActions conversation={conversation} />
          ) : (
            <ConversationMoreMenu conversation={conversation} />
          )}
        </div>
      ) : null}
    </div>
  );
}

const channelLogoColours = {
  messenger: 'text-facebook',
  instagram: 'text-instagram',
  whatsapp: 'text-whatsapp',
  website: 'text-info',
} as const;

function ConversationHeader({ conversation }: { conversation: ConversationResponse }) {
  const window = replyWindow(conversation);
  const windowOver = window.state === 'closed' || window.state === 'template-only';
  const name = contactDisplayName(conversation);
  return (
    <div className="flex min-w-0 flex-1 basis-48 items-center gap-2.5">
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-full bg-neutral-soft text-xs font-semibold text-text-secondary max-md:size-11"
      >
        {initialsOf(name)}
      </span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-2">
          <h2 className="truncate text-base font-semibold">{name}</h2>
          <Badge variant={windowOver ? 'neutral' : 'warning'}>
            {windowOver ? 'Window over' : window.label}
          </Badge>
        </div>
        <p className="flex items-center gap-1 text-xs text-text-muted">
          <ChannelLogo
            channel={conversation.channel}
            size={14}
            className={channelLogoColours[conversation.channel]}
          />
          {channelNames[conversation.channel]}
        </p>
      </div>
    </div>
  );
}

type MessageListProps = {
  panel: ChatScreenQuery['panel'];
  messages: ReturnType<typeof useConversationMessages>;
  onQuote?: (body: string) => void;
};

function MessageList({ panel, messages, onQuote }: MessageListProps) {
  if (messages.isError && !messages.data)
    return (
      <div className="flex-1 p-3">
        <QueryError
          message={messages.error.message}
          onRetry={() => void messages.refetch()}
          retryLabel="Retry messages"
        />
      </div>
    );
  if (!messages.data)
    return (
      <div aria-busy="true" className="flex-1 space-y-3 p-3">
        <p className="sr-only">Loading messages</p>
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="ml-auto h-10 w-1/2" />
        <Skeleton className="h-10 w-3/5" />
      </div>
    );

  return <MessageHistory panel={panel} messages={messages} onQuote={onQuote} />;
}

function MessageHistory({ panel, messages, onQuote }: MessageListProps) {
  const { viewport, onScroll, loadEarlier } = useMessageScroll(messages, panel);
  const items = messages.data?.pages.flatMap((page) => page.items).toReversed() ?? [];

  return (
    <div
      ref={viewport}
      role="region"
      aria-label="Message history"
      tabIndex={0}
      className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4 [overflow-anchor:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
      onScroll={onScroll}
    >
      {messages.hasNextPage ? (
        <Button
          variant="secondary"
          className="mb-3 shrink-0 self-center"
          disabled={messages.isFetchingNextPage}
          onClick={loadEarlier}
        >
          {messages.isFetchNextPageError ? 'Retry earlier messages' : 'Show earlier messages'}
        </Button>
      ) : null}
      {items.length ? (
        <ul className="mt-auto space-y-4">
          {items.map((message) => (
            <MessageBubble key={message.id} message={message} onQuote={onQuote} />
          ))}
        </ul>
      ) : (
        <p className="mt-auto text-center text-text-muted">No messages yet.</p>
      )}
    </div>
  );
}

function useMessageScroll(
  messages: ReturnType<typeof useConversationMessages>,
  panel: ChatScreenQuery['panel'],
) {
  const viewport = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const anchor = useRef<{ top: number; height: number; pageCount: number } | null>(null);
  const pageCount = messages.data?.pages.length ?? 0;

  useLayoutEffect(() => {
    const view = viewport.current;
    if (!view || !view.clientHeight) return;
    const previous = anchor.current;
    if (previous && pageCount > previous.pageCount) {
      view.scrollTop = previous.top + view.scrollHeight - previous.height;
      anchor.current = null;
    } else if (!previous && pinned.current) {
      view.scrollTop = view.scrollHeight;
    }
  }, [messages.data, pageCount, panel]);

  function onScroll(event: UIEvent<HTMLDivElement>) {
    const { scrollHeight, clientHeight, scrollTop } = event.currentTarget;
    pinned.current = scrollHeight - clientHeight - scrollTop < 48;
  }

  function loadEarlier() {
    const view = viewport.current;
    if (view) anchor.current = { top: view.scrollTop, height: view.scrollHeight, pageCount };
    void messages.fetchNextPage().then((result) => {
      if (result.isError) anchor.current = null;
    });
  }

  return { viewport, onScroll, loadEarlier };
}
