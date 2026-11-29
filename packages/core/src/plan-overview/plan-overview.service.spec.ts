import { describe, expect, it } from 'vitest';

import type { BillingService } from '../billing/billing.service';
import type { ContactListService } from '../contacts/contact-list.service';
import type { MembersService } from '../team/members.service';
import type { UsageService } from '../usage/usage.service';
import { PlanOverviewService } from './plan-overview.service';

const subscription = {
  planCode: 'growth',
  planName: 'Growth',
  limits: { customers: 10_000, seats: 5 },
  status: 'active' as const,
  billingCycle: 'monthly' as const,
  pricePoisha: 349_000,
  trialEndsAt: null,
  currentPeriodStart: new Date('2026-11-01T00:00:00Z'),
  currentPeriodEnd: new Date('2026-12-01T00:00:00Z'),
  isCancellationScheduled: false,
  pendingPlanName: null,
  renewalMethod: 'bkash_agreement' as const,
};

function service() {
  return new PlanOverviewService(
    { currentSubscription: async () => subscription } as unknown as BillingService,
    {
      summary: async () => ({ allowance: 2_000, remaining: 580, periodEnd: new Date() }),
    } as unknown as UsageService,
    { counts: async () => ({ all: 2_486 }) } as unknown as ContactListService,
    { seatsUsed: async () => 4 } as unknown as MembersService,
  );
}

describe('PlanOverviewService', () => {
  it('adds 15% VAT to the next bill and reports usage against the plan', async () => {
    const overview = await service().overview('store-id');
    expect(overview.nextBillPoisha).toBe(401_350);
    expect(overview.usage).toContainEqual({ key: 'customers', used: 2_486, allowance: 10_000 });
    expect(overview.usage).toContainEqual({ key: 'seats', used: 4, allowance: 5 });
    expect(overview.usage).toContainEqual({ key: 'ai_content', used: 1_420, allowance: 2_000 });
  });
});
