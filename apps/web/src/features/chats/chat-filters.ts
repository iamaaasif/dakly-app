import { type ChannelConnection } from '@dakly/contracts/channels';
import { type ConversationListQuery } from '@dakly/contracts/chats';
import {
  type conversationFolders,
  type conversationStates,
} from '@dakly/contracts/conversation-lists';

import { chatScreenChannels, type chatSorts } from './chat-screen-constants';
import type { ChatScreenQuery } from './chat-screen-query';

export type { ChatScreenQuery };

export const chatSortLabels: Record<(typeof chatSorts)[number], string> = {
  needs_you: 'Needs you first',
  unread: 'Unread first',
  waiting: 'Waiting longest',
};

export const chatFolderLabels: Record<(typeof conversationFolders)[number], string> = {
  all: 'All conversations',
  mine: 'Mine',
  unassigned: 'Unassigned',
  unreplied: 'Unreplied',
  ai_handling: 'AI handling',
  order_request: 'Order Request',
  not_customers: 'Not customers',
  spam: 'Spam',
};

export const chatStateLabels: Record<(typeof conversationStates)[number], string> = {
  open: 'Open Chats',
  snoozed: 'Snoozed',
  resolved: 'Resolved',
};

export const chatChannelLabels: Record<(typeof chatScreenChannels)[number], string> = {
  messenger: 'Messenger',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  website: 'Website',
  comments: 'Comments',
};

const channelOfKind = {
  facebook_page: 'messenger',
  instagram: 'instagram',
  whatsapp: 'whatsapp',
  website: 'website',
} as const;

// Only channels the shop has connected get a chip. Comments exist only for a Page or Instagram.
export function connectedScreenChannels(
  connections: Pick<ChannelConnection, 'kind' | 'status'>[],
): (typeof chatScreenChannels)[number][] {
  const channels = new Set(
    connections.flatMap((connection) =>
      connection.status === 'disconnected' ? [] : [channelOfKind[connection.kind]],
    ),
  );
  const hasComments = channels.has('messenger') || channels.has('instagram');
  return chatScreenChannels.filter((channel) =>
    channel === 'comments' ? hasComments : channels.has(channel),
  );
}

export function conversationFilters(query: ChatScreenQuery): Partial<ConversationListQuery> {
  return {
    folder: query.folder,
    state: query.state,
    channel: query.channel === 'comments' ? undefined : query.channel,
    sort: query.sort,
    q: canSearch(query.q) ? query.q : undefined,
    assigneeUserId: query.assignee,
    label: query.label,
  };
}

// The API refuses a name search under three letters; digits search by phone from the first one.
export function canSearch(words: string | undefined): words is string {
  return Boolean(words && (words.length >= 3 || /^\d+$/.test(words)));
}

// Default values stay out of the address.
function unlessDefault<Value extends string>(value: Value | undefined, fallback: Value) {
  return value === fallback ? undefined : value;
}

export function chatsHref(query: Partial<ChatScreenQuery>) {
  const entries: [string, string | undefined][] = [
    ['folder', unlessDefault(query.folder, 'all')],
    ['state', unlessDefault(query.state, 'open')],
    ['channel', query.channel],
    ['sort', query.sort === 'needs_you' ? undefined : query.sort],
    ['q', query.q],
    ['assignee', query.assignee],
    ['label', query.label],
    ['chat', query.channel === 'comments' ? undefined : query.chat],
    ['panel', query.chat ? query.panel : undefined],
    ['post', query.channel === 'comments' ? query.post : undefined],
  ];
  const params = new URLSearchParams();
  for (const [name, value] of entries) if (value) params.set(name, value);
  const search = params.toString();
  return search ? `/chats?${search}` : '/chats';
}
