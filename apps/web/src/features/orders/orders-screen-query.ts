import { z } from 'zod';

import { shippingLabelOrderIdsSchema } from '@dakly/contracts/order-shipping-labels';
import { orderScreenQuerySchema } from '@dakly/contracts/orders';

type RawQuery = Record<string, string | string[] | undefined>;

const ordersNavigationSchema = orderScreenQuerySchema.safeExtend({
  labelOrderIds: shippingLabelOrderIdsSchema.optional(),
  tab: z.literal('inquiries').optional(),
});

export function parseOrdersScreen(raw: RawQuery) {
  const parsed = ordersNavigationSchema.safeParse(raw);
  if (!parsed.success) return undefined;
  const { selected, labelOrderIds, tab, ...query } = parsed.data;
  const chosen = Boolean(query.alert || tab || query.paymentStatus);
  return {
    query: { ...query, stage: query.stage ?? (chosen ? undefined : ('to_confirm' as const)) },
    selected,
    labelOrderIds,
    tab,
  };
}
