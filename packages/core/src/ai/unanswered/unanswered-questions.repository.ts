import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';

import type { unansweredCauses } from '@dakly/contracts/ai-unanswered-questions';
import { aiUnansweredQuestions } from '@dakly/db/schema/ai';

import { newId } from '../../platform/database/new-id';
import { TenantDatabase } from '../../platform/database/tenant-database';

// Cosine distance under which two questions count as the same one, in any of the three languages.
const SAME_QUESTION_DISTANCE = 0.25;
const LIST_LIMIT = 50;

type NewMiss = {
  question: string;
  embedding: readonly number[];
  model: string;
  cause: (typeof unansweredCauses)[number];
  now: Date;
};

@Injectable()
export class UnansweredQuestionsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // One statement: count the nearest open question when it is close enough, else add a new one.
  async record(storeId: string, miss: NewMiss): Promise<void> {
    const vector = JSON.stringify(miss.embedding);
    await this.database.forStore(storeId, (tx) =>
      tx.execute(sql`
        WITH nearest AS (
          SELECT id FROM ai_unanswered_questions
          WHERE store_id = ${storeId} AND status = 'open' AND embedding_model = ${miss.model}
            AND embedding <=> ${vector}::vector <= ${SAME_QUESTION_DISTANCE}
          ORDER BY embedding <=> ${vector}::vector
          LIMIT 1
        ),
        bumped AS (
          UPDATE ai_unanswered_questions SET times_asked = times_asked + 1,
            last_asked_at = ${miss.now}, updated_at = ${miss.now}
          WHERE store_id = ${storeId} AND id IN (SELECT id FROM nearest)
          RETURNING id
        )
        INSERT INTO ai_unanswered_questions
          (id, store_id, question, embedding, embedding_model, cause, first_asked_at, last_asked_at)
        SELECT ${newId()}, ${storeId}, ${miss.question}, ${vector}::vector, ${miss.model},
          ${miss.cause}, ${miss.now}, ${miss.now}
        WHERE NOT EXISTS (SELECT 1 FROM bumped)
      `),
    );
  }

  listOpen(storeId: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: aiUnansweredQuestions.id,
          question: aiUnansweredQuestions.question,
          timesAsked: aiUnansweredQuestions.timesAsked,
          cause: aiUnansweredQuestions.cause,
          firstAskedAt: aiUnansweredQuestions.firstAskedAt,
          lastAskedAt: aiUnansweredQuestions.lastAskedAt,
        })
        .from(aiUnansweredQuestions)
        .where(
          and(eq(aiUnansweredQuestions.storeId, storeId), eq(aiUnansweredQuestions.status, 'open')),
        )
        .orderBy(desc(aiUnansweredQuestions.timesAsked), desc(aiUnansweredQuestions.lastAskedAt))
        .limit(LIST_LIMIT),
    );
  }

  async findOpen(storeId: string, id: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ question: aiUnansweredQuestions.question })
        .from(aiUnansweredQuestions)
        .where(
          and(
            eq(aiUnansweredQuestions.storeId, storeId),
            eq(aiUnansweredQuestions.id, id),
            eq(aiUnansweredQuestions.status, 'open'),
          ),
        )
        // Two people answering the same question must not both teach it.
        .for('update'),
    );
    return row ?? null;
  }

  async close(
    storeId: string,
    id: string,
    change: { status: 'answered' | 'dismissed'; knowledgeItemId: string | null; now: Date },
  ): Promise<void> {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(aiUnansweredQuestions)
        .set({
          status: change.status,
          knowledgeItemId: change.knowledgeItemId,
          updatedAt: change.now,
        })
        .where(and(eq(aiUnansweredQuestions.storeId, storeId), eq(aiUnansweredQuestions.id, id))),
    );
  }
}
