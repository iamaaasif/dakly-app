import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { notificationsKeys } from '../api/notifications-keys';
import { openLongPoll } from '@/lib/realtime/open-long-poll';
import { openWebSocket } from '@/lib/realtime/open-websocket';
import { RealtimeClient } from '@/lib/realtime/realtime-client';
import { useSessionContext } from '@/lib/session-context';

const POLL_WHILE_DOWN_MS = 15_000;
const INBOX_BURST_MS = 300;

// The first signal for a chat reads it at once; signals during the next 300 ms read it once more.
// The keys are the Chats feature's; features cannot import each other.
function inboxReader(client: QueryClient, contextTag: string | undefined) {
  const busyChats = new Map<string, { isDirty: boolean }>();
  const readChat = (conversationId: string) => {
    const keys = [
      ['chats', contextTag, 'list'],
      ['chats', contextTag, 'counts'],
      ['chats', contextTag, 'conversation', conversationId],
      ['chats', contextTag, 'messages', conversationId],
    ];
    for (const queryKey of keys) void client.invalidateQueries({ queryKey });
  };
  return (conversationId: string) => {
    const busy = busyChats.get(conversationId);
    if (busy) {
      busy.isDirty = true;
      return;
    }
    readChat(conversationId);
    const entry = { isDirty: false };
    busyChats.set(conversationId, entry);
    setTimeout(() => {
      busyChats.delete(conversationId);
      if (entry.isDirty) readChat(conversationId);
    }, INBOX_BURST_MS);
  };
}

function socketUrl() {
  const url = new URL('/api/realtime', window.location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}

// One connection per page, carrying notifications and a signal that the shop's chats changed, opened
// again when the session's shop or access changes. While it is down the notification queries are
// polled instead, every 15 seconds, and everything is read again when it comes back.
export function useEventStream() {
  const client = useQueryClient();
  const contextTag = useSessionContext().data?.contextTag;

  useEffect(() => {
    // A chat that needs a person arrives as a notification, so the inbox reads again too. The key is
    // the Chats feature's root; features cannot import each other.
    const refresh = () => {
      void client.invalidateQueries({ queryKey: notificationsKeys.all });
      void client.invalidateQueries({ queryKey: ['chats'] });
    };
    const refreshInbox = inboxReader(client, contextTag);
    let poll: ReturnType<typeof setInterval> | undefined;
    const stopPolling = () => {
      clearInterval(poll);
      poll = undefined;
    };
    const realtime = new RealtimeClient({
      openSocket: openWebSocket(socketUrl()),
      openLongPoll: openLongPoll(contextTag),
    });
    realtime.onEvent((event) => {
      if (event.type === 'frame')
        return event.frame.type === 'notification'
          ? refresh()
          : refreshInbox(event.frame.data.conversationId);
      if (event.type === 'disconnected') poll ??= setInterval(refresh, POLL_WHILE_DOWN_MS);
      if (event.type === 'ended') stopPolling();
      // Inbox signals are not replayed, so a connection that was down reads everything again. A
      // first connection has no id to replay from, so it reads the notifications and the chat list
      // and counts again, for anything that arrived since the page's first read. The open thread
      // is left alone, because reading it again at page load moves its scroll position.
      if (event.type === 'connected') {
        stopPolling();
        if (event.isReconnect) refresh();
        else {
          void client.invalidateQueries({ queryKey: notificationsKeys.all });
          for (const part of ['list', 'counts'])
            void client.invalidateQueries({ queryKey: ['chats', contextTag, part] });
        }
      }
      if (event.type === 'reset') refresh();
    });
    realtime.connect();
    return () => {
      stopPolling();
      realtime.close();
    };
  }, [client, contextTag]);
}
