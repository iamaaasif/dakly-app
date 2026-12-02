import type { ConversationResponse } from '@dakly/contracts/chats';

import type { InboxRepository } from './inbox.repository';

type ConversationRow = NonNullable<Awaited<ReturnType<InboxRepository['find']>>>;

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
