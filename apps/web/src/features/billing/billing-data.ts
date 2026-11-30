import type { PlanOverview } from '@dakly/contracts/billing';

import { useSessionContext } from '@/lib/session-context';

export const cycleLabels = { monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };

export function useCanChangeBilling(status?: PlanOverview['status']) {
  const { data } = useSessionContext();
  // Both billing edits and ownership transfer are owner-only in team/permissions.
  const isOwner = data?.currentStore?.canTransferOwnership === true;
  return isOwner && status !== 'cancelled' && status !== 'read_only';
}
