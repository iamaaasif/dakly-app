import { bigint, check, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { billingCycles, couponKinds, subscriptionStatuses } from '@dakly/contracts/billing';

import { isOneOf, poisha, timestamptz } from './columns';
import { stores } from './stores';

export const companySubscriptionHistory = pgTable(
  'company_subscription_history',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    storeId: uuid('store_id')
      .notNull()
      .references(() => stores.id, { onDelete: 'cascade' }),
    recordedAt: timestamptz('recorded_at').notNull(),
    status: text('status', { enum: subscriptionStatuses }),
    billingCycle: text('billing_cycle', { enum: billingCycles }),
    periodStart: timestamptz('period_start'),
    periodEnd: timestamptz('period_end'),
    periodPricePoisha: poisha('period_price_poisha'),
    trialEndsAt: timestamptz('trial_ends_at'),
    couponKind: text('coupon_kind', { enum: couponKinds }),
    couponDiscountPercent: integer('coupon_discount_percent'),
    couponDiscountPoisha: poisha('coupon_discount_poisha'),
    couponEndsAt: timestamptz('coupon_ends_at'),
  },
  (table) => [
    index('company_subscription_history_store_date_idx').on(
      table.storeId,
      table.recordedAt,
      table.id,
    ),
    check('company_subscription_history_status', isOneOf(table.status, subscriptionStatuses)),
    check('company_subscription_history_cycle', isOneOf(table.billingCycle, billingCycles)),
    check('company_subscription_history_coupon_kind', isOneOf(table.couponKind, couponKinds)),
  ],
);

export const companyShopActivation = pgTable('company_shop_activation', {
  storeId: uuid('store_id')
    .primaryKey()
    .references(() => stores.id, { onDelete: 'cascade' }),
  firstConnectedAt: timestamptz('first_connected_at'),
  firstChatAt: timestamptz('first_chat_at'),
});
