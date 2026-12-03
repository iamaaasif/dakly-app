import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm';

import type {
  AssistantHistoryQuery,
  AssistantProductDraft,
  AssistantProductReview,
} from '@dakly/contracts/assistant';
import { assistantMessages } from '@dakly/db/schema/ai';

import { TenantDatabase } from '../platform/database/tenant-database';

const messages = assistantMessages;
const pageFields = {
  id: messages.id,
  role: messages.role,
  content: messages.content,
  dataUsed: messages.dataUsed,
  createdAt: messages.createdAt,
};
const byUser = (storeId: string, userId: string, since: Date) =>
  and(eq(messages.storeId, storeId), eq(messages.userId, userId), gte(messages.createdAt, since));

@Injectable()
export class AssistantHistoryRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  threads(storeId: string, userId: string, since: Date, { cursor, limit }: AssistantHistoryQuery) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .selectDistinctOn([messages.threadId], {
          id: messages.threadId,
          title: messages.content,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(
          and(
            byUser(storeId, userId, since),
            eq(messages.role, 'user'),
            cursor ? lt(messages.threadId, cursor) : undefined,
          ),
        )
        .orderBy(desc(messages.threadId), asc(messages.createdAt), asc(messages.id))
        .limit(limit + 1),
    );
  }

  entries(
    storeId: string,
    userId: string,
    { threadId, since, cursor, limit }: AssistantHistoryQuery & { threadId: string; since: Date },
  ) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(pageFields)
        .from(messages)
        .where(
          and(
            byUser(storeId, userId, since),
            eq(messages.threadId, threadId),
            cursor ? lt(messages.id, cursor) : undefined,
          ),
        )
        .orderBy(desc(messages.id))
        .limit(limit + 1),
    );
  }

  unanswered(
    storeId: string,
    userId: string,
    since: Date,
    { cursor, limit }: AssistantHistoryQuery,
  ) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(pageFields)
        .from(messages)
        .where(
          and(
            byUser(storeId, userId, since),
            eq(messages.role, 'user'),
            sql`${messages.dataUsed}->>'unanswered' = 'true'`,
            cursor ? lt(messages.id, cursor) : undefined,
          ),
        )
        .orderBy(desc(messages.id))
        .limit(limit + 1),
    );
  }

  async append(
    storeId: string,
    userId: string,
    entry: {
      threadId: string;
      question: string;
      answer: string;
      sources: string[];
      productDraft?: AssistantProductDraft;
      productReview?: AssistantProductReview;
      unanswered: boolean;
      createdAt: Date;
    },
  ) {
    const identity = { storeId, userId, threadId: entry.threadId, createdAt: entry.createdAt };
    await this.database.forStore(storeId, (tx) =>
      tx.insert(messages).values([
        {
          ...identity,
          role: 'user',
          content: entry.question,
          dataUsed: { unanswered: entry.unanswered },
        },
        {
          ...identity,
          role: 'assistant',
          content: entry.answer,
          dataUsed: {
            sources: entry.sources,
            ...(entry.productDraft ? { productDraft: entry.productDraft } : {}),
            ...(entry.productReview ? { productReview: entry.productReview } : {}),
          },
        },
      ]),
    );
  }

  async purgeExpiredBatch(storeId: string, before: Date, userId?: string) {
    const expired = and(
      eq(messages.storeId, storeId),
      lt(messages.createdAt, before),
      userId ? eq(messages.userId, userId) : undefined,
    );
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .delete(messages)
        .where(
          and(
            expired,
            inArray(
              messages.id,
              tx.select({ id: messages.id }).from(messages).where(expired).limit(500),
            ),
          ),
        )
        .returning({ id: messages.id }),
    );
    return rows.length;
  }
}
