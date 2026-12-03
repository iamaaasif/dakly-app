import { z } from 'zod';

import { customerInsightKinds, customerInsightSources } from './contacts';

// Feature 03: a card is shown only with this many orders in its period.
export const MIN_INSIGHT_ORDERS = 100;
export const INSIGHT_PERIOD_DAYS = 90;

const count = z.int().nonnegative();
const percent = z.number().min(0).max(100);

// What the fixed calculation found. The chart and the sentences read only these numbers.
export const insightFiguresSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('first_product_regulars'),
    categories: z.array(
      z.strictObject({
        categoryName: z.string(),
        customers: count,
        boughtAgain: count,
        percentBoughtAgain: percent,
      }),
    ),
  }),
  z.strictObject({
    kind: z.literal('due_to_reorder'),
    dueNow: count,
    // Customers whose next order is expected in each of the next four weeks, from the first one.
    weeks: z.array(z.strictObject({ weekStart: z.iso.date(), customers: count })),
  }),
  z.strictObject({
    kind: z.literal('best_time'),
    // Weekday 0 is Sunday. Hours are the shop's own clock.
    topSlots: z.array(
      z.strictObject({
        weekday: z.int().min(0).max(6),
        hour: z.int().min(0).max(23),
        orders: count,
      }),
    ),
  }),
  z.strictObject({
    kind: z.literal('loyalty_steps'),
    buyers: count,
    reachedSecond: count,
    reachedThird: count,
    reachedFifth: count,
  }),
  z.strictObject({
    kind: z.literal('places'),
    districts: z.array(
      z.strictObject({
        district: z.string(),
        orders: count,
        customers: count,
        percentRepeat: percent,
      }),
    ),
  }),
]);
export type InsightFigures = z.infer<typeof insightFiguresSchema>;

export const customerInsightsQuerySchema = z.strictObject({
  source: z.enum(customerInsightSources).default('all'),
});
export type CustomerInsightsQuery = z.infer<typeof customerInsightsQuerySchema>;

export const customerInsightSchema = z.strictObject({
  id: z.uuid(),
  kind: z.enum(customerInsightKinds),
  figures: insightFiguresSchema,
  factText: z.string().nullable(),
  tipText: z.string().nullable(),
  builtAt: z.iso.datetime(),
});
export type CustomerInsightResponse = z.infer<typeof customerInsightSchema>;

const customerInsightKpisSchema = z.strictObject({
  repeatPurchasePercent: percent.nullable(),
  usualGapDays: z.number().nonnegative().nullable(),
  averageSpendPoisha: z.int().nonnegative().nullable(),
});
export type CustomerInsightKpis = z.infer<typeof customerInsightKpisSchema>;

export const customerInsightsResponseSchema = z.strictObject({
  source: z.enum(customerInsightSources),
  periodStart: z.iso.date().nullable(),
  periodEnd: z.iso.date().nullable(),
  ordersInPeriod: count,
  kpis: customerInsightKpisSchema.nullable().optional(),
  // False below MIN_INSIGHT_ORDERS: the screen says "Insights appear after 100 orders".
  ready: z.boolean(),
  suggestedCampaignTime: z.iso.datetime().optional(),
  insights: z.array(customerInsightSchema),
});
export type CustomerInsightsResponse = z.infer<typeof customerInsightsResponseSchema>;

export type InsightCampaignAudience = { segmentId: string };
