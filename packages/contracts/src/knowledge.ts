import { z } from 'zod';

import { type knowledgeKinds, type knowledgeStatuses } from './ai';

export const knowledgeFileBytes = 10 * 1024 * 1024;
export const knowledgeUploadSchema = z.strictObject({
  fileName: z.string().trim().min(1).max(200),
  contentType: z.enum(['application/pdf', 'text/plain']),
  sizeBytes: z.int().min(1).max(knowledgeFileBytes),
});
export type KnowledgeUploadInput = z.infer<typeof knowledgeUploadSchema>;
export type KnowledgeUploadResponse = { fileId: string; uploadUrl: string };

export const knowledgeAnswerMaxLength = 20_000;
export const knowledgeAnswerSchema = z
  .string()
  .trim()
  .min(1)
  .max(knowledgeAnswerMaxLength)
  .refine((text) => !text.includes('\u0000'), 'Remove the null character');
// A short label for the list; the AI searches the question and answer, not the title.
export const knowledgeTitleSchema = z.string().trim().min(1).max(120);
export const knowledgeQuestionSchema = z.string().trim().min(1).max(500);
// A few words customers use for this answer; the screen shows at most four.
export const knowledgeKeywordsSchema = z.array(z.string().trim().min(1).max(40)).max(10);
const fileId = z.uuid();
// Only the scheme is checked here; the page fetcher refuses internal addresses when it reads.
export const knowledgeLinkSchema = z
  .string()
  .trim()
  .max(2000)
  .pipe(z.url({ protocol: /^https?$/ }));

export const createKnowledgeItemSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('policy'),
    title: knowledgeTitleSchema.optional(),
    question: knowledgeQuestionSchema.optional(),
    answer: knowledgeAnswerSchema,
    keywords: knowledgeKeywordsSchema.optional(),
  }),
  z.strictObject({ kind: z.literal('file'), fileId }),
  z.strictObject({ kind: z.literal('url'), url: knowledgeLinkSchema }),
]);

export const changeKnowledgeItemSchema = z.union([
  z.strictObject({
    title: knowledgeTitleSchema.optional(),
    question: knowledgeQuestionSchema.optional(),
    answer: knowledgeAnswerSchema,
    keywords: knowledgeKeywordsSchema.optional(),
  }),
  z.strictObject({ fileId }),
]);

// Polish with AI rewrites the reply the owner typed; the suggested words come from the question.
export const polishKnowledgeAnswerSchema = z.strictObject({
  question: knowledgeQuestionSchema.optional(),
  answer: knowledgeAnswerSchema,
});
export const suggestKnowledgeKeywordsSchema = z.strictObject({
  question: knowledgeQuestionSchema,
  answer: knowledgeAnswerSchema.optional(),
});
export type PolishKnowledgeAnswerInput = z.infer<typeof polishKnowledgeAnswerSchema>;
export type SuggestKnowledgeKeywordsInput = z.infer<typeof suggestKnowledgeKeywordsSchema>;
export type PolishedKnowledgeAnswerResponse = { answer: string };
export type SuggestedKnowledgeKeywordsResponse = { keywords: string[] };

// Add many questions and answers from one CSV. The text is read in the browser, so a file with or
// without a byte order mark arrives the same way.
export const knowledgeCsvMaxCharacters = 500_000;
export const knowledgeCsvMaxRows = 200;
export const knowledgeItemLimit = 500;
export const importKnowledgeCsvSchema = z.strictObject({
  csv: z.string().min(1).max(knowledgeCsvMaxCharacters),
});
export type ImportKnowledgeCsvInput = z.infer<typeof importKnowledgeCsvSchema>;
export type KnowledgeCsvRowError = {
  // The line in the file, counting the header as line 1.
  row: number;
  column: 'title' | 'question' | 'answer' | 'keywords';
  message: string;
};
export type KnowledgeCsvImportResponse = { createdCount: number; errors: KnowledgeCsvRowError[] };

export const listKnowledgeItemsQuerySchema = z.strictObject({
  cursor: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type CreateKnowledgeItemInput = z.infer<typeof createKnowledgeItemSchema>;
export type ChangeKnowledgeItemInput = z.infer<typeof changeKnowledgeItemSchema>;
export type ListKnowledgeItemsQuery = z.infer<typeof listKnowledgeItemsQuerySchema>;

export type KnowledgeItemResponse = {
  id: string;
  kind: (typeof knowledgeKinds)[number];
  title: string | null;
  question: string | null;
  answer: string | null;
  keywords: string[];
  fileId: string | null;
  fileName: string | null;
  sourceUrl: string | null;
  status: (typeof knowledgeStatuses)[number];
  factsCount: number;
  timesUsed: number;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
};

export type KnowledgeItemListResponse = {
  items: KnowledgeItemResponse[];
  nextCursor: string | null;
};

// What the AI reads besides answers and files, for the two cards at the top of the Knowledge tab.
export type KnowledgeSummaryResponse = { productsCount: number; storeRulesCount: number };
