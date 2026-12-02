import { z } from 'zod';

import { handoverReasons } from './chats';

export const aiRegressionCaseStatuses = ['pending', 'approved', 'rejected'] as const;
export const aiRegressionCaseLanguages = ['bangla', 'banglish', 'mixed', 'english'] as const;

export const aiRegressionCaseFilterSchema = z.strictObject({
  status: z.enum(aiRegressionCaseStatuses).default('pending'),
});

// The owner reads the saved question, fixes it if needed, says what the AI should have done, and
// approves or rejects it. Only an approved case joins the reply eval.
export const decideAiRegressionCaseSchema = z.strictObject({
  status: z.enum(['approved', 'rejected']),
  question: z.string().trim().min(1).max(1000),
  language: z.enum(aiRegressionCaseLanguages),
  // The reason a person should have taken over, or null when the AI should have answered.
  expectedHandover: z.enum(handoverReasons).nullable(),
  // The taka amounts an answer to this question may state. Any other amount fails the case.
  allowedAmountsTaka: z.array(z.number().nonnegative().max(10_000_000)).max(20),
});

export type AiRegressionCaseFilter = z.infer<typeof aiRegressionCaseFilterSchema>;
export type DecideAiRegressionCaseInput = z.infer<typeof decideAiRegressionCaseSchema>;

export type AiRegressionCaseItem = {
  id: string;
  status: (typeof aiRegressionCaseStatuses)[number];
  question: string;
  language: (typeof aiRegressionCaseLanguages)[number];
  expectedHandover: (typeof handoverReasons)[number] | null;
  allowedAmountsTaka: number[];
  // The rating reason that created the case.
  ratingReason: string;
  createdAt: string;
  decidedAt: string | null;
};

export type AiRegressionCaseList = { items: AiRegressionCaseItem[] };

// An approved case in the shape of a golden eval case (`goldenCaseSchema` in core reads it back).
export type AiRegressionExportCase = {
  id: string;
  language: (typeof aiRegressionCaseLanguages)[number];
  question: string;
  expectedHandover: (typeof handoverReasons)[number] | null;
  allowedAmountsTaka: number[];
};
