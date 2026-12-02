import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { conversations, messages } from '@dakly/db/schema/chats';

import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class SystemMessagesRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  append(
    storeId: string,
    input: { conversationId: string; contactId: string; body: string; createdAt: Date },
  ) {
    const { conversationId, contactId, body, createdAt } = input;
    return this.database.forStore(storeId, async (tx) => {
      // A concurrent contact merge can move a conversation to another contact.
      const [conversation] = await tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.id, conversationId),
            eq(conversations.contactId, contactId),
          ),
        )
        .for('no key update');
      if (!conversation) return false;
      await tx.insert(messages).values({
        storeId,
        conversationId,
        body,
        createdAt,
        direction: 'out',
        authorType: 'system',
        kind: 'system',
        status: 'received',
      });
      return true;
    });
  }
}
