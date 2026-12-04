import { sql } from 'drizzle-orm';
import { index, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core';

export function socialCommentReplyIndexes(table: {
  storeId: AnyPgColumn;
  status: AnyPgColumn;
  postTargetId: AnyPgColumn;
  contactId: AnyPgColumn;
  conversationId: AnyPgColumn;
  channelConnectionId: AnyPgColumn;
  privateReplyExternalId: AnyPgColumn;
  privateReplyRespondedAt: AnyPgColumn;
}) {
  return [
    index('social_comments_store_id_status_idx').on(table.storeId, table.status),
    index('social_comments_post_target_id_idx').on(table.postTargetId),
    index('social_comments_contact_id_idx').on(table.contactId),
    index('social_comments_conversation_id_idx').on(table.conversationId),
    uniqueIndex('social_comments_private_reply_receipt_idx')
      .on(table.storeId, table.channelConnectionId, table.privateReplyExternalId)
      .where(sql`${table.privateReplyExternalId} is not null`),
    index('social_comments_contact_response_idx')
      .on(table.storeId, table.contactId, table.privateReplyRespondedAt)
      .where(sql`${table.privateReplyRespondedAt} is not null`),
  ];
}
