import { z } from 'zod';

import { customerInsightSources } from '@dakly/contracts/contacts';

export const insightViews = ['top', 'habits', 'products', 'loyalty', 'places'] as const;
export const insightViewSchema = z.enum(insightViews).catch('top');
const insightSourceSchema = z.enum(customerInsightSources).catch('all');
const querySchema = z.object({ source: insightSourceSchema, view: insightViewSchema });

export type CustomerInsightsQuery = z.infer<typeof querySchema>;
export type InsightView = CustomerInsightsQuery['view'];

export function parseCustomerInsightsQuery(raw: Record<string, unknown>): CustomerInsightsQuery {
  return querySchema.parse(raw);
}

export function customerInsightsHref({ source, view }: CustomerInsightsQuery) {
  const query = new URLSearchParams();
  if (source !== 'all') query.set('source', source);
  if (view !== 'top') query.set('view', view);
  return query.size ? `?${query}` : '/customers/insights';
}
