import { z } from 'zod';

import {
  knowledgeAnswerSchema,
  knowledgeKeywordsSchema,
  knowledgeQuestionSchema,
} from '@dakly/contracts/knowledge';

// What the model returns: a suggestion, or null when the reply holds nothing general to learn.
export const draftedAnswerSchema = z.object({
  suggestion: z
    .object({
      question: knowledgeQuestionSchema,
      answer: knowledgeAnswerSchema,
      keywords: knowledgeKeywordsSchema,
    })
    .nullable(),
});
