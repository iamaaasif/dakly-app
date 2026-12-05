import type { PlanOverview, PublicPlan } from '@dakly/contracts/billing';
import { releaseOnePaymentGateways } from '@dakly/contracts/payments';

import { useSessionContext } from '@/lib/session-context';

const gatewayLabels = { nagad: 'Nagad', bkash: 'bKash', city_bank: 'City Bank cards' } as const;

export const billingGatewayChoices = [
  ...Object.entries(gatewayLabels).map(([gateway, name]) => ({
    name,
    available: releaseOnePaymentGateways.some((enabled) => enabled === gateway),
  })),
  { name: 'Bangla QR', available: false },
];

export const cycleLabels = { monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };

export function planPriceForCycle(plan: PublicPlan, cycle: PlanOverview['billingCycle']) {
  return {
    monthly: plan.monthlyPricePoisha,
    quarterly: plan.quarterlyPricePoisha,
    yearly: plan.yearlyPricePoisha,
  }[cycle];
}

export function useIsBillingOwner() {
  const { data } = useSessionContext();
  // Both billing edits and ownership transfer are owner-only in team/permissions.
  return data?.currentStore?.canTransferOwnership === true;
}

export function useCanChangeBilling(status?: PlanOverview['status']) {
  return useIsBillingOwner() && status !== 'cancelled' && status !== 'read_only';
}
