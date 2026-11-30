import type { AiUsage, PlanOverview, PlansResponse, PublicPlan } from '@dakly/contracts/billing';

import { useSessionContext } from '@/lib/session-context';

// PAY-12 and PAY-13 roll out independently of the billing pages.
export type BillingCycle = PlanOverview['billingCycle'] | 'quarterly';
export type BillingPlan = PublicPlan & { quarterlyPricePoisha?: number };
export type CreditPool = {
  total: number;
  fromPlan: number;
  purchased: number;
  planAllowance: number;
  planResetsAt: string;
};
export type BillingOverview = Omit<PlanOverview, 'billingCycle'> & {
  billingCycle: BillingCycle;
  pendingBillingCycle?: BillingCycle | null;
  aiCredits?: CreditPool;
};
export type BillingUsage = AiUsage & { aiCredits?: CreditPool };
export type BillingPlans = Omit<PlansResponse, 'plans'> & { plans: BillingPlan[] };
export type PlanChangeResult = {
  pendingPlanCode: string | null;
  pendingBillingCycle: BillingCycle | null;
  effectiveAt: string;
  nextBillPoisha: number;
};

export const cycleLabels = { monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };

export function useCanChangeBilling(status?: BillingOverview['status']) {
  const { data } = useSessionContext();
  // Both billing edits and ownership transfer are owner-only in team/permissions.
  const isOwner = data?.currentStore?.canTransferOwnership === true;
  return isOwner && status !== 'cancelled' && status !== 'read_only';
}
