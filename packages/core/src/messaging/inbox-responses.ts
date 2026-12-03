import type { ConversationMessageResponse, ConversationResponse } from '@dakly/contracts/chats';

import type { InboxRepository } from './inbox.repository';

export type ConversationRow = NonNullable<Awaited<ReturnType<InboxRepository['find']>>>;
type MessageRow = Awaited<ReturnType<InboxRepository['messages']>>[number];

const failureReasons = {
  auth_error: 'permission_missing',
  rejected: 'send_rejected',
  window_closed: 'window_closed',
  recipient_unreachable: 'recipient_unreachable',
  connection_unavailable: 'connection_unavailable',
} as const;

export function messageResponse({ errorCode, ...row }: MessageRow): ConversationMessageResponse {
  const failureReason =
    row.status === 'failed' && errorCode && errorCode in failureReasons
      ? failureReasons[errorCode as keyof typeof failureReasons]
      : null;
  return {
    ...row,
    sentAt: row.sentAt?.toISOString() ?? null,
    removedAt: row.removedAt?.toISOString() ?? null,
    failureReason,
  };
}

export function conversationResponse({
  aiResumesAt,
  handedOverAt,
  windowExpiresAt,
  laterLead,
  ...row
}: ConversationRow): ConversationResponse {
  return {
    ...row,
    aiResumesAt: aiResumesAt?.toISOString() ?? null,
    handedOverAt: handedOverAt?.toISOString() ?? null,
    windowExpiresAt: windowExpiresAt?.toISOString() ?? null,
    ...(laterLead ? { laterLead } : {}),
  };
}
