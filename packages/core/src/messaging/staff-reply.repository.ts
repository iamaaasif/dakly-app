import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gt, lt, ne } from 'drizzle-orm';

import { messages } from '@dakly/db/schema/chats';

import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class StaffReplyRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // A person's reply and what the customer wrote since the person last replied, oldest first. The
  // AI's own messages in between, such as a hold message at hand-over, do not end the question.
  async context(storeId: string, messageId: string) {
    return this.database.forStore(storeId, async (tx) => {
      const [reply] = await tx
        .select({
          conversationId: messages.conversationId,
          createdAt: messages.createdAt,
          body: messages.body,
        })
        .from(messages)
        .where(
          and(
            eq(messages.storeId, storeId),
            eq(messages.id, messageId),
            eq(messages.direction, 'out'),
            eq(messages.authorType, 'user'),
            ne(messages.kind, 'note'),
          ),
        );
      if (!reply?.body) return undefined;
      const [previous] = await tx
        .select({ createdAt: messages.createdAt })
        .from(messages)
        .where(
          and(
            eq(messages.storeId, storeId),
            eq(messages.conversationId, reply.conversationId),
            eq(messages.direction, 'out'),
            eq(messages.authorType, 'user'),
            ne(messages.kind, 'note'),
            lt(messages.createdAt, reply.createdAt),
          ),
        )
        .orderBy(desc(messages.createdAt))
        .limit(1);
      const asked = await tx
        .select({ body: messages.body, mediaText: messages.mediaText })
        .from(messages)
        .where(
          and(
            eq(messages.storeId, storeId),
            eq(messages.conversationId, reply.conversationId),
            eq(messages.direction, 'in'),
            ne(messages.kind, 'note'),
            lt(messages.createdAt, reply.createdAt),
            previous ? gt(messages.createdAt, previous.createdAt) : undefined,
          ),
        )
        .orderBy(desc(messages.createdAt))
        .limit(4);
      return {
        conversationId: reply.conversationId,
        replyText: reply.body,
        customerTexts: asked
          .reverse()
          .flatMap(({ body, mediaText }) => [body ?? mediaText ?? ''])
          .filter((text) => text.trim() !== ''),
      };
    });
  }
}
