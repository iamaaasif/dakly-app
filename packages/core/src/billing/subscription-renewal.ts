import type { billingCycles } from '@dakly/contracts/billing';
import type { SubscriptionPaymentTerms } from '@dakly/contracts/payments';
import { cyclePricePoisha, monthsPerBillingCycle } from '@dakly/contracts/plan-pricing';

import { DAY_MS } from '../platform/time';
import { billingError } from './billing.errors';

type Cycle = (typeof billingCycles)[number];
type CyclePrices = { monthlyPricePoisha: number };

// The one place a cycle turns into a catalogue price; the discounts live in plan-pricing.ts.
export function priceForCycle(plan: CyclePrices, cycle: Cycle): number {
  return cyclePricePoisha(plan.monthlyPricePoisha, cycle);
}

// A paid plan with a zero price for a cycle means staff have not set that price yet.
export function offeredPrice(plan: Parameters<typeof priceForCycle>[0], cycle: Cycle) {
  const price = priceForCycle(plan, cycle);
  if (price === 0 && plan.monthlyPricePoisha > 0) throw billingError('CYCLE_NOT_OFFERED');
  return price;
}

export function isOffered(plan: { kind: string; isPublic: boolean; retiredAt: Date | null }) {
  return plan.kind === 'plan' && plan.isPublic && plan.retiredAt === null;
}

// Days after the due date. The first three are retries, the last starts read-only mode (PAY-R15).
export const DUNNING_DAYS = [1, 3, 5, 8] as const;

export function nextPeriodEnd(start: Date, cycle: Cycle): Date {
  const end = new Date(start);
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() + monthsPerBillingCycle[cycle]);
  const lastDay = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0)).getUTCDate();
  end.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  return end;
}

export function dunningStepAt(pastDueSince: Date, step: number): Date | null {
  const days = DUNNING_DAYS[step];
  return days === undefined ? null : new Date(pastDueSince.getTime() + days * DAY_MS);
}

type Coupon = {
  kind: 'percent' | 'amount' | null;
  discountPercent: number | null;
  discountAmountPoisha: number | null;
};

// A coupon with an end time stops applying once the period it ends in is over; forever has none.
export function renewalAmountPoisha(
  pricePoisha: number,
  coupon: Coupon | null,
  couponEndsAt: Date | null,
  periodEnd: Date,
): number {
  if (!coupon?.kind || (couponEndsAt && couponEndsAt <= periodEnd)) return pricePoisha;
  const discount =
    coupon.kind === 'percent'
      ? Math.floor((pricePoisha * (coupon.discountPercent ?? 0)) / 100)
      : (coupon.discountAmountPoisha ?? 0);
  return Math.max(0, pricePoisha - discount);
}

type Terms = {
  billingCycle: Cycle;
  pendingBillingCycle: Cycle | null;
  planId: string;
  pricePoisha: number;
  plan: CyclePrices;
  pendingPlan: ({ id: string } & CyclePrices) | null;
  pendingPricePoisha: number | null;
  priceChangeStartsAt: Date | null;
  coupon: Coupon | null;
  couponEndsAt: Date | null;
  currentPeriodEnd: Date;
};

// The plan, cycle and price the next period starts with: a scheduled plan or cycle change, or a
// price change whose notice period has passed (ADM-R10), less any coupon still running.
export function nextPeriodTerms(subscription: Terms) {
  const { pendingPlan, currentPeriodEnd, pendingPricePoisha } = subscription;
  const billingCycle = subscription.pendingBillingCycle ?? subscription.billingCycle;
  const isPriceChangeApplied =
    pendingPricePoisha !== null &&
    subscription.priceChangeStartsAt !== null &&
    subscription.priceChangeStartsAt <= currentPeriodEnd;
  const pricePoisha = priceFor(subscription, isPriceChangeApplied);
  return {
    planId: pendingPlan?.id ?? subscription.planId,
    billingCycle,
    pricePoisha,
    hasPendingChange:
      isPriceChangeApplied || pendingPlan !== null || subscription.pendingBillingCycle !== null,
    amountPoisha: renewalAmountPoisha(
      pricePoisha,
      subscription.coupon,
      subscription.couponEndsAt,
      currentPeriodEnd,
    ),
  };
}

function priceFor(subscription: Terms, isPriceChangeApplied: boolean): number {
  const { pendingPlan, pendingBillingCycle } = subscription;
  // A new plan or a new cycle is priced from the catalogue; the stored price belongs to the old terms.
  if (pendingPlan || pendingBillingCycle)
    return priceForCycle(
      pendingPlan ?? subscription.plan,
      pendingBillingCycle ?? subscription.billingCycle,
    );
  return isPriceChangeApplied
    ? (subscription.pendingPricePoisha ?? subscription.pricePoisha)
    : subscription.pricePoisha;
}

export function matchesSubscriptionTerms(
  quoted: SubscriptionPaymentTerms,
  periodEnd: Date,
  terms: { planId: string; billingCycle: Cycle },
) {
  return (
    quoted.periodEnd === periodEnd.toISOString() &&
    quoted.planId === terms.planId &&
    quoted.billingCycle === terms.billingCycle
  );
}
