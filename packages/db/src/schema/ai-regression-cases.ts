import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import {
  aiRegressionCaseLanguages,
  aiRegressionCaseStatuses,
} from '@dakly/contracts/ai-regression-cases';
import { handoverReasons } from '@dakly/contracts/chats';

import { users } from './auth';
import { createdAt, id, isOneOf, timestamptz, updatedAt } from './columns';
import { stores } from './stores';

// A bad AI rating saved as a test case. The question has its phone numbers, emails, links and the
// customer's name removed before it is stored, and only an approved case reaches the reply eval.
export const aiRegressionCases = pgTable(
  'ai_regression_cases',
  {
    id: id(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id),
    // The rated AI reply. One case per reply, so rating it bad twice adds nothing.
    messageId: uuid('message_id').notNull(),
    status: text('status', { enum: aiRegressionCaseStatuses }).notNull().default('pending'),
    question: text('question').notNull(),
    language: text('language', { enum: aiRegressionCaseLanguages }).notNull(),
    expectedHandover: text('expected_handover', { enum: handoverReasons }),
    // Taka, as the golden set writes amounts; this is eval data, not money the shop handles.
    allowedAmountsTaka: jsonb('allowed_amounts_taka').$type<number[]>().notNull().default([]),
    ratingReason: text('rating_reason').notNull(),
    decidedByUserId: uuid('decided_by_user_id').references(() => users.id),
    decidedAt: timestamptz('decided_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('ai_regression_cases_store_message_key').on(table.storeId, table.messageId),
    index('ai_regression_cases_store_status_idx').on(table.storeId, table.status, table.createdAt),
    index('ai_regression_cases_decided_by_idx').on(table.decidedByUserId),
    check('ai_regression_cases_status', isOneOf(table.status, aiRegressionCaseStatuses)),
    check('ai_regression_cases_language', isOneOf(table.language, aiRegressionCaseLanguages)),
    check(
      'ai_regression_cases_decided',
      sql`(${table.status} = 'pending') = (${table.decidedAt} is null)`,
    ),
  ],
);
