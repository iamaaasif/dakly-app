import { z } from 'zod';

import {
  knowledgeAnswerSchema,
  knowledgeKeywordsSchema,
  knowledgeQuestionSchema,
} from './knowledge';

// waiting: the AI handed the chat over and no one has answered yet. pending: a suggestion is ready
// for the owner. skipped: the reply held a price, stock, discount or personal detail, so nothing
// was suggested.
export const answerSuggestionStatuses = [
  'waiting',
  'pending',
  'approved',
  'dismissed',
  'skipped',
] as const;

// What the owner saves: the suggestion as written or edited. It becomes a taught answer, so it
// takes the same fields as one.
export const approveAnswerSuggestionSchema = z.strictObject({
  question: knowledgeQuestionSchema,
  answer: knowledgeAnswerSchema,
  keywords: knowledgeKeywordsSchema.optional(),
});
export type ApproveAnswerSuggestionInput = z.infer<typeof approveAnswerSuggestionSchema>;

export type AnswerSuggestionItem = {
  id: string;
  question: string;
  answer: string;
  keywords: string[];
  createdAt: string;
};

export type AnswerSuggestionsResponse = { items: AnswerSuggestionItem[] };
