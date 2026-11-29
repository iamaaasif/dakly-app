import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNotNull } from 'drizzle-orm';

import { conversations, messages } from '@dakly/db/schema/chats';
import { contactIdentities } from '@dakly/db/schema/contacts';

import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class WebsiteVisitorHistoryRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // Only what a visitor may read: their own texts and the shop's and AI's replies. Internal
  // notes and system lines stay out.
  list(
    storeId: string,
    input: { channelConnectionId: string; visitorId: string; after?: string; limit: number },
  ) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: messages.id,
          authorType: messages.authorType,
          body: messages.body,
          createdAt: messages.createdAt,
        })
        .from(contactIdentities)
        .innerJoin(
          conversations,
          and(
            eq(conversations.storeId, contactIdentities.storeId),
            eq(conversations.channelConnectionId, contactIdentities.channelConnectionId),
            eq(conversations.contactId, contactIdentities.contactId),
          ),
        )
        .innerJoin(
          messages,
          and(
            eq(messages.storeId, conversations.storeId),
            eq(messages.conversationId, conversations.id),
          ),
        )
        .where(
          and(
            eq(contactIdentities.storeId, storeId),
            eq(contactIdentities.channelConnectionId, input.channelConnectionId),
            eq(contactIdentities.externalId, input.visitorId),
            eq(messages.kind, 'text'),
            isNotNull(messages.body),
            inArray(messages.authorType, ['customer', 'ai', 'user']),
            input.after ? gt(messages.id, input.after) : undefined,
          ),
        )
        .orderBy(asc(messages.id))
        .limit(input.limit),
    );
  }
}
