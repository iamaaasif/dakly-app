import { Inject, Injectable } from '@nestjs/common';
import { and, eq, exists, inArray } from 'drizzle-orm';

import { conversations, messages } from '@dakly/db/schema/chats';

import { TenantDatabase } from '../platform/database/tenant-database';
import { conversationFields } from './conversation-fields.repository';

export type WorkflowChatTarget = {
  contactId: string;
  conversationId?: string;
  inboundMessageId?: string;
};

@Injectable()
export class WorkflowChatRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async findActive(
    storeId: string,
    { contactId, conversationId, inboundMessageId }: WorkflowChatTarget,
  ) {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select(conversationFields)
        .from(conversations)
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.contactId, contactId),
            inArray(conversations.status, ['open', 'needs_you']),
            conversationId === undefined ? undefined : eq(conversations.id, conversationId),
            inboundMessageId === undefined
              ? undefined
              : exists(
                  tx
                    .select({ id: messages.id })
                    .from(messages)
                    .where(
                      and(
                        eq(messages.storeId, storeId),
                        eq(messages.conversationId, conversations.id),
                        eq(messages.id, inboundMessageId),
                        eq(messages.direction, 'in'),
                        eq(messages.authorType, 'customer'),
                        eq(messages.status, 'received'),
                      ),
                    ),
                ),
          ),
        )
        .orderBy(conversations.id)
        .limit(2)
        .for('no key update'),
    );
    return rows.length === 1 ? rows[0] : undefined;
  }
}
