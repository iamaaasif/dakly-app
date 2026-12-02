import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNotNull, notInArray, or } from 'drizzle-orm';

import { conversations, messages } from '@dakly/db/schema/chats';
import { contactIdentities } from '@dakly/db/schema/contacts';

import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class WebsiteVisitorHistoryRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // The visitor behind a website chat, for the signals that name a conversation.
  async visitorOfConversation(storeId: string, conversationId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ visitorId: contactIdentities.externalId })
        .from(conversations)
        .innerJoin(
          contactIdentities,
          and(
            eq(contactIdentities.storeId, conversations.storeId),
            eq(contactIdentities.channelConnectionId, conversations.channelConnectionId),
            eq(contactIdentities.contactId, conversations.contactId),
          ),
        )
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.id, conversationId),
            eq(conversations.channel, 'website'),
          ),
        ),
    );
    return row?.visitorId;
  }

  // Only what a visitor may read: their own texts and photos and the shop's and AI's replies. Internal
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
          attachments: messages.attachments,
          card: messages.card,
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
            inArray(messages.kind, ['text', 'image']),
            // A photo or a card may come without words.
            or(isNotNull(messages.body), isNotNull(messages.attachments), isNotNull(messages.card)),
            inArray(messages.authorType, ['customer', 'ai', 'user']),
            // A reply the visitor cannot have yet, or one that never went out, stays hidden.
            notInArray(messages.status, ['queued', 'failed']),
            input.after ? gt(messages.id, input.after) : undefined,
          ),
        )
        .orderBy(asc(messages.id))
        .limit(input.limit),
    );
  }
}
