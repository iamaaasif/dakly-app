import { Inject, Injectable } from '@nestjs/common';
import {
  type SQL,
  and,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import type { MessageAttachment } from '@dakly/contracts/chats';
import { conversations, messages } from '@dakly/db/schema/chats';
import { contactMemories } from '@dakly/db/schema/contact-memory';

import { newId } from '../platform/database/new-id';
import { TenantDatabase } from '../platform/database/tenant-database';
import { outboundIdempotencyKey } from './outgoing-channel-message';

type ConversationInput = Pick<
  typeof conversations.$inferInsert,
  'channel' | 'channelConnectionId' | 'contactId'
>;
type MessageInput = {
  conversationId: string;
  externalMessageId: string;
  idempotencyKey: string;
  senderIdentityId: string;
  text: string | null;
  attachments: MessageAttachment[];
  sentAt: Date;
};

// A late delivery of an older message cannot replace a newer referral.
function newerReferral(
  referral: {
    adId: string | null;
    postId: string | null;
    title: string | null;
    photoUrl: string | null;
  },
  sentAt: string,
) {
  const isNewer = sql`(${conversations.referredAt} is null or ${conversations.referredAt} < ${sentAt}::timestamptz)`;
  return {
    referralAdId: sql`case when ${isNewer} then ${referral.adId} else ${conversations.referralAdId} end`,
    referralPostId: sql`case when ${isNewer} then ${referral.postId} else ${conversations.referralPostId} end`,
    referralTitle: sql`case when ${isNewer} then ${referral.title} else ${conversations.referralTitle} end`,
    referralPhotoUrl: sql`case when ${isNewer} then ${referral.photoUrl} else ${conversations.referralPhotoUrl} end`,
    referredAt: sql`case when ${isNewer} then ${sentAt}::timestamptz else ${conversations.referredAt} end`,
  };
}

@Injectable()
export class InboundMessagingRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // Keeps the row so the chat shows that a message was unsent, but drops what the customer wrote.
  removeMessage(
    storeId: string,
    target: { senderIdentityId: string; externalMessageId: string },
    removedAt: Date,
  ) {
    return this.database.forStore(storeId, async (tx) => {
      const [removed] = await tx
        .update(messages)
        .set({ body: null, mediaText: null, attachments: null, card: null, removedAt })
        .where(
          and(
            eq(messages.storeId, storeId),
            eq(messages.direction, 'in'),
            eq(messages.senderIdentityId, target.senderIdentityId),
            eq(messages.externalId, target.externalMessageId),
            isNull(messages.removedAt),
          ),
        )
        .returning({ id: messages.id });
      return removed !== undefined;
    });
  }

  claimMessageKey(storeId: string, idempotencyKey: string): Promise<boolean> {
    return this.database.forStore(storeId, async (tx) => {
      // A replay must wait before it can change the sender's identity.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`${storeId}:${idempotencyKey}`}, 0))`,
      );
      const [message] = await tx
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.storeId, storeId), eq(messages.idempotencyKey, idempotencyKey)));
      return !message;
    });
  }

  getConversation(storeId: string, input: ConversationInput, now: Date) {
    return this.database.forStore(storeId, async (tx) => {
      const fields = {
        id: conversations.id,
        status: conversations.status,
        lastInboundAt: conversations.lastInboundAt,
        version: conversations.version,
      };
      for (;;) {
        const [existing] = await tx
          .select(fields)
          .from(conversations)
          .where(
            and(
              eq(conversations.storeId, storeId),
              eq(conversations.channelConnectionId, input.channelConnectionId),
              eq(conversations.contactId, input.contactId),
            ),
          );
        if (existing) return { ...existing, started: false };
        const [inserted] = await tx
          .insert(conversations)
          .values({ id: newId(), storeId, ...input, createdAt: now, updatedAt: now })
          .onConflictDoNothing({
            target: [conversations.channelConnectionId, conversations.contactId],
          })
          .returning(fields);
        if (inserted) return { ...inserted, started: true };
      }
    });
  }

  async insertMessage(storeId: string, input: MessageInput, now: Date) {
    const [message] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(messages)
        .values({
          storeId,
          conversationId: input.conversationId,
          idempotencyKey: input.idempotencyKey,
          senderIdentityId: input.senderIdentityId,
          externalId: input.externalMessageId,
          sentAt: input.sentAt,
          body: input.text,
          direction: 'in',
          authorType: 'customer',
          kind: input.text ? 'text' : (input.attachments[0]?.kind ?? 'text'),
          attachments: input.attachments.length ? input.attachments : null,
          status: 'received',
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: messages.id }),
    );
    return message;
  }

  async advanceConversation(
    storeId: string,
    {
      conversationId,
      at,
      expiry,
      preview,
      reopenVersion,
      referral,
    }: {
      conversationId: string;
      at: Date;
      expiry: Date;
      preview: string;
      reopenVersion?: number;
      referral?: {
        adId: string | null;
        postId: string | null;
        title: string | null;
        photoUrl: string | null;
      };
    },
    now: Date,
  ) {
    const sentAt = at.toISOString();
    const canReopen =
      reopenVersion === undefined ? undefined : sql`${conversations.version} = ${reopenVersion}`;
    // A provider can deliver an older message after memory has processed the conversation.
    const invalidatesMemory = sql`
      coalesce(${conversations.lastInboundAt}, ${conversations.memoryBuiltThroughMessageAt})
        > ${sentAt}::timestamptz
      and not exists (
        select 1 from ${contactMemories}
        where ${contactMemories.storeId} = ${storeId}
          and ${contactMemories.contactId} = ${conversations.contactId}
          and ${contactMemories.clearedAt} >= ${sentAt}::timestamptz
      )
    `;
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(conversations)
        .set({
          ...(canReopen && {
            status: sql`case when ${canReopen} then 'open' else ${conversations.status} end`,
            version: sql`case when ${canReopen} then ${conversations.version} + 1 else ${conversations.version} end`,
          }),
          lastInboundAt: sql`greatest(${conversations.lastInboundAt}, ${sentAt}::timestamptz)`,
          lastMessageAt: sql`greatest(${conversations.lastMessageAt}, ${sentAt}::timestamptz)`,
          windowExpiresAt: sql`greatest(${conversations.windowExpiresAt}, ${expiry.toISOString()}::timestamptz)`,
          lastMessagePreview: sql`case when ${conversations.lastMessageAt} > ${sentAt}::timestamptz then ${conversations.lastMessagePreview} else ${preview} end`,
          unreadCount: sql`${conversations.unreadCount} + 1`,
          memoryVersion: sql`case when ${invalidatesMemory} then ${conversations.memoryVersion} + 1 else ${conversations.memoryVersion} end`,
          // A draft written before this message no longer answers the customer.
          suggestedReply: null,
          ...(referral && newerReferral(referral, sentAt)),
          updatedAt: now,
        })
        .where(and(eq(conversations.storeId, storeId), eq(conversations.id, conversationId))),
    );
  }

  // A tap is the customer acting, so it keeps the window open like a message, but it adds no
  // message, preview or unread count.
  async recordTap(
    storeId: string,
    {
      conversationId,
      contactId,
      at,
      expiry,
    }: {
      conversationId: string;
      contactId: string;
      at: Date;
      expiry: Date;
    },
    now: Date,
  ) {
    const [updated] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(conversations)
        .set({
          lastInboundAt: sql`greatest(${conversations.lastInboundAt}, ${at.toISOString()}::timestamptz)`,
          windowExpiresAt: sql`greatest(${conversations.windowExpiresAt}, ${expiry.toISOString()}::timestamptz)`,
          updatedAt: now,
        })
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.id, conversationId),
            eq(conversations.contactId, contactId),
          ),
        )
        .returning({ id: conversations.id }),
    );
    return updated !== undefined;
  }

  // The Page where the contact wrote last, for a message that is not tied to one Page.
  async findLatestInbound(
    storeId: string,
    contactId: string,
    channel: 'messenger' | 'instagram' | 'whatsapp',
  ) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          connectionId: conversations.channelConnectionId,
          lastInboundAt: conversations.lastInboundAt,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.contactId, contactId),
            eq(conversations.channel, channel),
            isNotNull(conversations.lastInboundAt),
          ),
        )
        .orderBy(desc(conversations.lastInboundAt))
        .limit(1),
    );
    return row;
  }

  hasInboundReplyAfterOutbound(
    storeId: string,
    {
      conversationId,
      outboundProviderMessageId,
      inboundMessageId,
    }: { conversationId: string; outboundProviderMessageId: string; inboundMessageId?: string },
  ): Promise<boolean> {
    return this.hasReplyAfterAnchor(
      storeId,
      'out',
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.externalId, outboundProviderMessageId),
      ),
      inboundMessageId,
    );
  }

  hasInboundReplyAfterOperation(storeId: string, contactId: string, operationKey: string) {
    return this.hasReplyAfterAnchor(
      storeId,
      'out',
      and(
        eq(messages.idempotencyKey, outboundIdempotencyKey(operationKey)),
        eq(conversations.contactId, contactId),
        inArray(messages.status, ['sent', 'delivered', 'read']),
      ),
    );
  }

  async hasInboundReplyAfterTrigger(storeId: string, contactId: string, inboundMessageId: string) {
    if (!z.uuid().safeParse(inboundMessageId).success) return false;
    return this.hasReplyAfterAnchor(
      storeId,
      'in',
      and(
        eq(messages.id, inboundMessageId),
        eq(conversations.contactId, contactId),
        eq(messages.authorType, 'customer'),
        eq(messages.status, 'received'),
      ),
    );
  }

  private async hasReplyAfterAnchor(
    storeId: string,
    anchorDirection: 'in' | 'out',
    anchor: SQL | undefined,
    inboundMessageId?: string,
  ): Promise<boolean> {
    const reply = alias(messages, 'reply');
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: messages.id })
        .from(messages)
        .innerJoin(
          conversations,
          and(
            eq(conversations.id, messages.conversationId),
            eq(conversations.storeId, messages.storeId),
          ),
        )
        .where(
          and(
            eq(messages.storeId, storeId),
            eq(messages.direction, anchorDirection),
            anchor,
            exists(
              tx
                .select({ id: reply.id })
                .from(reply)
                .where(
                  and(
                    eq(reply.storeId, messages.storeId),
                    eq(reply.conversationId, messages.conversationId),
                    inboundMessageId === undefined ? undefined : eq(reply.id, inboundMessageId),
                    eq(reply.direction, 'in'),
                    eq(reply.authorType, 'customer'),
                    eq(reply.status, 'received'),
                    gt(reply.sentAt, messages.sentAt),
                    // A message already present in the trigger burst is not a new reply.
                    anchorDirection === 'in'
                      ? sql`(${reply.createdAt}, ${reply.id}) > (${messages.createdAt}, ${messages.id})`
                      : undefined,
                  ),
                ),
            ),
          ),
        )
        .limit(1),
    );
    return row !== undefined;
  }

  async hasStaffReplySince(storeId: string, contactId: string, since: Date) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: messages.id })
        .from(messages)
        .innerJoin(
          conversations,
          and(
            eq(conversations.storeId, messages.storeId),
            eq(conversations.id, messages.conversationId),
          ),
        )
        .where(
          and(
            eq(messages.storeId, storeId),
            eq(conversations.contactId, contactId),
            eq(messages.direction, 'out'),
            eq(messages.authorType, 'user'),
            gte(messages.createdAt, since),
          ),
        )
        .limit(1),
    );
    return row !== undefined;
  }

  findLastInbound(storeId: string, connectionId: string, contactIds: string[]) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({ contactId: conversations.contactId, lastInboundAt: conversations.lastInboundAt })
        .from(conversations)
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.channelConnectionId, connectionId),
            inArray(conversations.contactId, contactIds),
          ),
        ),
    );
  }
}
