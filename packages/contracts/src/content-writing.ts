import { z } from 'zod';

import { searchText } from './search-text';
import { contentKinds, contentLanguages } from './social';

export const contentTones = ['friendly', 'festive', 'urgent', 'premium', 'playful'] as const;

export const contentLengths = ['short', 'medium', 'long'] as const;

export const productDescriptionRequestSchema = z.strictObject({
  tone: z.enum(contentTones),
  language: z.enum(contentLanguages),
});

// The offer the owner chose in the wizard; it is the only discount a post may state.
const discountPercent = z.number().int().min(1).max(90).optional();

const writeRequestSchema = productDescriptionRequestSchema.extend({
  kind: z.enum(contentKinds),
  productId: z.uuid().optional(),
});

export const contentWriteRequestSchema = z
  .discriminatedUnion('operation', [
    writeRequestSchema.extend({
      operation: z.literal('generate'),
      topic: searchText.max(2000).optional(),
      length: z.enum(contentLengths).optional(),
      hashtags: z.boolean().optional(),
      orderLine: z.boolean().optional(),
      // One option for one credit, when the screen shows a single post.
      single: z.boolean().optional(),
      discountPercent,
    }),
    writeRequestSchema.extend({
      operation: z.enum(['shorten', 'friendlier', 'translate']),
      body: searchText.max(20_000),
    }),
    writeRequestSchema.extend({
      operation: z.literal('revise'),
      body: searchText.max(20_000),
      instruction: searchText.max(500),
      discountPercent,
    }),
  ])
  .superRefine((input, context) => {
    if (input.kind === 'product_description' && !input.productId)
      context.addIssue({ code: 'custom', path: ['productId'], message: 'Choose a saved product' });
    if (input.operation === 'generate' && !input.topic && !input.productId)
      context.addIssue({
        code: 'custom',
        path: ['topic'],
        message: 'Enter a topic or choose a saved product',
      });
    if (input.kind === 'product_description' && input.operation === 'generate' && input.topic)
      context.addIssue({
        code: 'custom',
        path: ['topic'],
        message: 'Write a description from the saved product details',
      });
  });

export const contentIdeas = [
  'New arrival',
  'Sale or offer',
  'Festival greeting',
  'Back in stock',
  'Thank you',
  'Behind the scenes',
] as const;
export const weeklyPlanKinds = ['facebook_post', 'instagram_caption', 'whatsapp'] as const;

// A plan is ideas, not finished text: the shop writes each one with Write 3 options, which
// keeps the price, stock and discount checks on every word that goes out.
export const weeklyPlanOutputSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        day: z.iso.date(),
        kind: z.enum(weeklyPlanKinds),
        idea: z.enum(contentIdeas),
        title: searchText.max(100),
        productId: z.uuid().nullable(),
      }),
    )
    .min(3)
    .max(7),
});

export const contentWriteOutputSchema = z.strictObject({ options: z.array(z.string()) });

export type WeeklyPlanItem = z.infer<typeof weeklyPlanOutputSchema>['items'][number] & {
  productName: string | null;
};
export const weeklyPlanIdSchema = z.uuid();
export type WeeklyPlan = {
  id: string;
  aiRunId: string;
  items: WeeklyPlanItem[];
  approvedAt: string | null;
};
export type SharedWeeklyPlan = { plan: WeeklyPlan | null };
export type ContentWriteInput = z.infer<typeof contentWriteRequestSchema>;
export type ProductDescriptionInput = z.infer<typeof productDescriptionRequestSchema>;
export type ContentWriteResult = z.infer<typeof contentWriteOutputSchema> & {
  aiRunId: string;
};

export const contentCreditsSchema = z.strictObject({
  remaining: z.number().int().nonnegative(),
  allowance: z.number().int().nonnegative(),
  resetsAt: z.iso.datetime(),
  canWriteThreeOptions: z.boolean().optional(),
});

export type ContentCredits = z.infer<typeof contentCreditsSchema>;
