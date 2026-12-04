import { isMetaChatChannel, type chatChannels } from '@dakly/contracts/channels';

import type { OutboxService } from '../platform/outbox/outbox.service';
import { inboundAttachments, type InboundMessageInput } from './inbound-attachment-input';

type SavedInbound = {
  message: { id: string };
  conversation: { id: string; started: boolean };
  contactId: string;
  connectionId: string;
  identityId: string;
  channel: (typeof chatChannels)[number];
};

export type RecordQuotedReply = (reply: {
  messageId: string;
  conversationId: string;
  contactId: string;
  connectionId: string;
  identityId: string;
  replyToExternalMessageId: string;
}) => Promise<void>;

export async function publishInboundMessage(
  outbox: OutboxService,
  storeId: string,
  {
    input,
    saved,
    now,
    recordQuotedReply,
  }: {
    input: InboundMessageInput;
    saved: SavedInbound;
    now: Date;
    recordQuotedReply?: RecordQuotedReply;
  },
) {
  const { message, conversation, contactId, connectionId, channel, identityId } = saved;
  const occurredAt = now.toISOString();
  if (conversation.started)
    await outbox.publish({
      type: 'conversation.started',
      storeId,
      occurredAt,
      payload: { conversationId: conversation.id, contactId, connectionId, channel },
    });
  if (inboundAttachments(input).length)
    await outbox.publish({
      type: 'message.attachments_requested',
      storeId,
      occurredAt,
      payload: { messageId: message.id },
    });
  const messageIds = { messageId: message.id, conversationId: conversation.id, contactId };
  const { replyToExternalMessageId } = input;
  const quotedReply =
    isMetaChatChannel(channel) && replyToExternalMessageId
      ? { replyToExternalMessageId, connectionId, identityId }
      : undefined;
  // Attribution must see the response as soon as the same transaction makes the message visible.
  if (quotedReply && recordQuotedReply) await recordQuotedReply({ ...messageIds, ...quotedReply });
  await outbox.publish({
    type: 'message.received',
    storeId,
    occurredAt,
    payload: { ...messageIds, channel, ...quotedReply },
  });
}
