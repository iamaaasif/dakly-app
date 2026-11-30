import { z } from 'zod';

import { knowledgeAnswerSchema, knowledgeKeywordsSchema } from './knowledge';

// no_match: nothing in Knowledge came close. weak_match: passages came back but none looked related.
export const unansweredCauses = ['no_match', 'weak_match'] as const;
export const unansweredStatuses = ['open', 'answered', 'dismissed'] as const;

export const answerUnansweredQuestionSchema = z.strictObject({
  answer: knowledgeAnswerSchema,
  keywords: knowledgeKeywordsSchema.optional(),
});
export type AnswerUnansweredQuestionInput = z.infer<typeof answerUnansweredQuestionSchema>;

export type UnansweredQuestion = {
  id: string;
  // The wording of the first customer who asked; later similar questions are counted under it.
  question: string;
  timesAsked: number;
  cause: (typeof unansweredCauses)[number];
  firstAskedAt: string;
  lastAskedAt: string;
};
export type UnansweredQuestionListResponse = { items: UnansweredQuestion[] };
