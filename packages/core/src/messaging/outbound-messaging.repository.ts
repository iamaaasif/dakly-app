import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';

import { conversations, messages } from '@dakly/db/schema/chats';

import type { Transaction } from '../platform/database/scoped-transactions';
import { TenantDatabase } from '../platform/database/tenant-database';
import type { OutgoingChannelMessage } from './outgoing-channel-message';

type SendOutcome =
  | { status: 'sent'; externalId: string; sentAt: Date; errorCode: null }
  | { status: 'failed'; errorCode: string };

// The worker claims a queued send with this marker before it calls Meta.
// A queued row that keeps the marker waits for reconciliation.
export const SEND_UNCONFIRMED = 'send_unconfirmed';

function queuedMessage(storeId: string, messageId: string) {
  return and(
    eq(messages.storeId, storeId),
    eq(messages.id, messageId),
    eq(messages.status, 'queued'),
  );
}

@Injectable()
export class OutboundMessagingRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async findConversation(
    storeId: string,
    {
      contactId,
      connectionId,
      channel,
    }: Pick<OutgoingChannelMessage, 'contactId' | 'connectionId' | 'channel'>,
  ) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: conversations.id })
        .from(conversations)
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.contactId, contactId),
            eq(conversations.channelConnectionId, connectionId),
            eq(conversations.channel, channel),
          ),
        ),
    );
    return row;
  }

  async messengerSendConnection(
    storeId: string,
    {
      conversationId,
      contactId,
      identityId,
      idempotencyKey,
    }: {
      conversationId: string;
      contactId: string;
      identityId: string;
      idempotencyKey: string;
    },
  ) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ connectionId: conversations.channelConnectionId })
        .from(conversations)
        .innerJoin(
          messages,
          and(eq(messages.storeId, storeId), eq(messages.conversationId, conversations.id)),
        )
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.id, conversationId),
            eq(conversations.contactId, contactId),
            eq(conversations.channel, 'messenger'),
            eq(messages.direction, 'out'),
            eq(messages.recipientIdentityId, identityId),
            eq(messages.idempotencyKey, idempotencyKey),
          ),
        ),
    );
    return row?.connectionId;
  }

  async queue(
    storeId: string,
    input: Pick<
      OutgoingChannelMessage,
      'actor' | 'content' | 'identityId' | 'category' | 'aiSources' | 'image' | 'card' | 'template'
    > & {
      conversationId: string;
      idempotencyKey: string;
    },
    now: Date,
  ) {
    return this.database.forStore(storeId, async (tx) => {
      const { actor, content, conversationId, idempotencyKey } = input;
      const authorUserId = actor.kind === 'user' ? actor.userId : null;
      const aiRunId = actor.kind === 'ai' ? actor.aiRunId : null;
      const [inserted] = await tx
        .insert(messages)
        .values({
          storeId,
          conversationId,
          idempotencyKey,
          recipientIdentityId: input.identityId,
          sendCategory: input.category,
          body: content,
          authorType: actor.kind,
          authorUserId,
          aiRunId,
          aiSources: input.aiSources,
          card: input.card,
          template: input.template,
          attachments: input.image && [
            { kind: 'image', status: 'stored', ...input.image, read: 'done' },
          ],
          direction: 'out',
          kind: content || !input.image ? 'text' : 'image',
          status: 'queued',
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: messages.id });
      if (inserted) return { message: inserted, created: true };
      const existing = await this.findQueued(tx, storeId, input);
      return { message: existing, created: false };
    });
  }

  // The same operation key can come again from a retry; it must match what was queued.
  private async findQueued(
    tx: Transaction,
    storeId: string,
    input: Pick<OutgoingChannelMessage, 'actor' | 'content' | 'identityId' | 'category'> & {
      conversationId: string;
      idempotencyKey: string;
    },
  ) {
    const { actor, content, conversationId, idempotencyKey } = input;
    const authorUserId = actor.kind === 'user' ? actor.userId : null;
    const aiRunId = actor.kind === 'ai' ? actor.aiRunId : null;
    const [existing] = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.storeId, storeId),
          eq(messages.idempotencyKey, idempotencyKey),
          eq(messages.direction, 'out'),
          eq(messages.conversationId, conversationId),
          eq(messages.recipientIdentityId, input.identityId),
          eq(messages.sendCategory, input.category),
          eq(messages.body, content),
          eq(messages.authorType, actor.kind),
          sql`${messages.authorUserId} is not distinct from ${authorUserId}::uuid`,
          sql`${messages.aiRunId} is not distinct from ${aiRunId}::uuid`,
        ),
      );
    return existing;
  }

  failUnclaimedForRecovery(storeId: string) {
    return this.database.inTransaction(storeId, (tx) =>
      tx
        .update(messages)
        .set({ status: 'failed', errorCode: 'store_inactive' })
        .from(conversations)
        .where(
          and(
            eq(messages.storeId, storeId),
            eq(conversations.storeId, storeId),
            eq(conversations.id, messages.conversationId),
            eq(messages.direction, 'out'),
            eq(messages.status, 'queued'),
            isNull(messages.errorCode),
            // A system Meta row can belong to a synchronous campaign or workflow send.
            or(inArray(messages.authorType, ['user', 'ai']), eq(conversations.channel, 'website')),
          ),
        )
        .returning({
          messageId: messages.id,
          conversationId: messages.conversationId,
          contactId: conversations.contactId,
          channel: conversations.channel,
        }),
    );
  }

  async findForDispatch(storeId: string, messageId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: messages.id,
          createdAt: messages.createdAt,
          conversationId: messages.conversationId,
          body: messages.body,
          attachments: messages.attachments,
          card: messages.card,
          template: messages.template,
          laterLeadSource: sql<[string, string] | null>`(select source->'refs'
            from jsonb_array_elements(case when jsonb_typeof(${messages.aiSources}) = 'array'
              then ${messages.aiSources} else '[]'::jsonb end) source
            where source->>'tool' = 'later_lead' limit 1)`,
          identityId: messages.recipientIdentityId,
          category: messages.sendCategory,
          authorType: messages.authorType,
          contactId: conversations.contactId,
          connectionId: conversations.channelConnectionId,
          channel: conversations.channel,
          lastInboundAt: conversations.lastInboundAt,
          windowExpiresAt: conversations.windowExpiresAt,
        })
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
            queuedMessage(storeId, messageId),
            eq(messages.direction, 'out'),
            eq(messages.kind, 'text'),
            isNull(messages.errorCode),
          ),
        ),
    );
    return row;
  }

  async markAttempt(
    storeId: string,
    messageId: string,
    replacement?: { body: string; template: OutgoingChannelMessage['template'] },
  ) {
    const [updated] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(messages)
        .set({ ...replacement, errorCode: SEND_UNCONFIRMED })
        .where(and(queuedMessage(storeId, messageId), isNull(messages.errorCode)))
        .returning({ id: messages.id }),
    );
    return updated !== undefined;
  }

  async releaseAttempt(storeId: string, messageId: string) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(messages)
        .set({ errorCode: null })
        .where(and(queuedMessage(storeId, messageId), eq(messages.errorCode, SEND_UNCONFIRMED))),
    );
  }

  async finish(
    storeId: string,
    messageId: string,
    outcome: SendOutcome,
    stage: 'unclaimed' | 'attempted',
  ) {
    const [updated] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(messages)
        .set(outcome)
        .where(
          and(
            queuedMessage(storeId, messageId),
            stage === 'attempted'
              ? eq(messages.errorCode, SEND_UNCONFIRMED)
              : isNull(messages.errorCode),
          ),
        )
        .returning({ id: messages.id }),
    );
    return updated !== undefined;
  }

  clearSuggestedReply(storeId: string, conversationId: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .update(conversations)
        .set({ suggestedReply: null })
        .where(and(eq(conversations.storeId, storeId), eq(conversations.id, conversationId))),
    );
  }

  advanceConversation(
    storeId: string,
    conversationId: string,
    { at, preview }: { at: Date; preview: string },
  ) {
    const timestamp = at.toISOString();
    return this.database.forStore(storeId, (tx) =>
      tx
        .update(conversations)
        .set({
          lastOutboundAt: sql`greatest(${conversations.lastOutboundAt}, ${timestamp}::timestamptz)`,
          lastMessageAt: sql`greatest(${conversations.lastMessageAt}, ${timestamp}::timestamptz)`,
          lastMessagePreview: sql`case when ${conversations.lastMessageAt} is null or
            ${conversations.lastMessageAt} <= ${timestamp}::timestamptz then ${preview}
            else ${conversations.lastMessagePreview} end`,
          updatedAt: sql`greatest(${conversations.updatedAt}, ${timestamp}::timestamptz)`,
        })
        .where(and(eq(conversations.storeId, storeId), eq(conversations.id, conversationId))),
    );
  }
}
