import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';

import { answerSuggestions } from '@dakly/db/schema/ai';

import { TenantDatabase } from '../platform/database/tenant-database';

const LIST_LIMIT = 50;

type Drafted = { question: string; answer: string; keywords: string[] };

@Injectable()
export class AnswerSuggestionsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // A repeat of the hand-over event finds the row and does nothing.
  async openWaiting(storeId: string, conversationId: string) {
    await this.database.forStore(storeId, (tx) =>
      tx.insert(answerSuggestions).values({ storeId, conversationId }).onConflictDoNothing(),
    );
  }

  async findWaiting(storeId: string, conversationId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: answerSuggestions.id })
        .from(answerSuggestions)
        .where(
          and(
            eq(answerSuggestions.storeId, storeId),
            eq(answerSuggestions.conversationId, conversationId),
            eq(answerSuggestions.status, 'waiting'),
          ),
        ),
    );
    return row;
  }

  async pendingCount(storeId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ total: sql<number>`count(*)::int` })
        .from(answerSuggestions)
        .where(
          and(eq(answerSuggestions.storeId, storeId), eq(answerSuggestions.status, 'pending')),
        ),
    );
    return row?.total ?? 0;
  }

  // Closes the waiting row with the reply it was drafted from. Only a row still waiting changes, so
  // two runs for one reply leave one suggestion.
  async settle(storeId: string, id: string, result: { staffMessageId: string; drafted?: Drafted }) {
    const { staffMessageId, drafted } = result;
    const settled = await this.database.forStore(storeId, (tx) =>
      tx
        .update(answerSuggestions)
        .set({
          status: drafted ? 'pending' : 'skipped',
          staffMessageId,
          question: drafted?.question ?? null,
          answer: drafted?.answer ?? null,
          keywords: drafted?.keywords ?? [],
        })
        .where(
          and(
            eq(answerSuggestions.storeId, storeId),
            eq(answerSuggestions.id, id),
            eq(answerSuggestions.status, 'waiting'),
          ),
        )
        .returning({ id: answerSuggestions.id }),
    );
    return settled.length > 0;
  }

  list(storeId: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: answerSuggestions.id,
          question: answerSuggestions.question,
          answer: answerSuggestions.answer,
          keywords: answerSuggestions.keywords,
          createdAt: answerSuggestions.createdAt,
        })
        .from(answerSuggestions)
        .where(and(eq(answerSuggestions.storeId, storeId), eq(answerSuggestions.status, 'pending')))
        .orderBy(desc(answerSuggestions.createdAt), desc(answerSuggestions.id))
        .limit(LIST_LIMIT),
    );
  }

  async find(storeId: string, id: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ status: answerSuggestions.status })
        .from(answerSuggestions)
        .where(and(eq(answerSuggestions.storeId, storeId), eq(answerSuggestions.id, id))),
    );
    return row;
  }

  async decide(
    storeId: string,
    id: string,
    decision: {
      status: 'approved' | 'dismissed';
      userId: string;
      knowledgeItemId?: string;
      now: Date;
    },
  ) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(answerSuggestions)
        .set({
          status: decision.status,
          decidedByUserId: decision.userId,
          decidedAt: decision.now,
          knowledgeItemId: decision.knowledgeItemId ?? null,
        })
        .where(
          and(
            eq(answerSuggestions.storeId, storeId),
            eq(answerSuggestions.id, id),
            eq(answerSuggestions.status, 'pending'),
          ),
        )
        .returning({ id: answerSuggestions.id }),
    );
    return row !== undefined;
  }
}
