import { describe, expect, it } from 'vitest';

import type { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { BillingRepository, Plan } from './billing.repository';
import { BillingService } from './billing.service';

const now = new Date('2028-01-31T10:00:00Z');
const plan: Plan = {
  id: 'plan-id',
  code: 'growth',
  name: 'Growth',
  kind: 'plan',
  isPublic: true,
  retiredAt: null,
  monthlyPricePoisha: 349000,
  yearlyPricePoisha: 3490000,
  trialDays: 14,
  limits: { customers: 10000 },
};
function service(change: Partial<Plan> = {}) {
  const repository = {
    findPlan: async () => ({ ...plan, ...change }),
    insertSubscription: async (_storeId: string, input: object) => input,
  };
  return new BillingService(
    repository as unknown as BillingRepository,
    { now: () => now } as Clock,
  );
}
describe('BillingService', () => {
  it('starts a zero-price cycle without a trial even when trial days are set', async () => {
    expect(
      await service({ monthlyPricePoisha: 0 }).startPlan('store-id', 'growth', 'monthly'),
    ).toMatchObject({
      status: 'active',
      trialEndsAt: null,
      currentPeriodPricePoisha: 0,
      currentPeriodEnd: new Date('2028-02-29T10:00:00Z'),
    });
  });
  it('uses the yearly price and current trial days for a paid trial', async () => {
    expect(
      await service({ trialDays: 30 }).startPlan('store-id', 'growth', 'yearly'),
    ).toMatchObject({
      billingCycle: 'yearly',
      status: 'trialing',
      currentPeriodPricePoisha: 3350400,
      trialEndsAt: new Date('2028-03-01T10:00:00Z'),
      currentPeriodEnd: new Date('2028-03-01T10:00:00Z'),
    });
  });
  it('refuses a paid plan with no trial until checkout exists', async () => {
    await expect(
      service({ trialDays: 0 }).startPlan('store-id', 'growth', 'monthly'),
    ).rejects.toMatchObject({ code: 'PLAN_NEEDS_PAYMENT', status: 409 });
  });
  it.each([{ kind: 'add_on' as const }, { isPublic: false }, { retiredAt: now }])(
    'refuses a plan that cannot be picked publicly %j',
    async (change) => {
      await expect(
        service(change).startPlan('store-id', 'growth', 'monthly'),
      ).rejects.toMatchObject({ code: 'PLAN_NOT_FOUND' });
    },
  );
  it('starts a quarterly plan at the quarterly price with a three-month period', async () => {
    expect(
      await service({ trialDays: 0, monthlyPricePoisha: 0 }).startPlan(
        'store-id',
        'growth',
        'quarterly',
      ),
    ).toMatchObject({
      billingCycle: 'quarterly',
      status: 'active',
      trialEndsAt: null,
      currentPeriodPricePoisha: 0,
      currentPeriodEnd: new Date('2028-04-30T10:00:00Z'),
    });
  });
  it('refuses a missing plan', async () => {
    const billing = new BillingService(
      { findPlan: async () => undefined } as unknown as BillingRepository,
      new Clock(),
    );
    await expect(billing.startPlan('store-id', 'missing', 'monthly')).rejects.toMatchObject({
      code: 'PLAN_NOT_FOUND',
    });
  });
  it('reads the unit allowance and the current period, with 0 for a unit the plan omits', async () => {
    const currentPeriodStart = new Date('2028-01-15T04:00:00Z');
    const currentPeriodEnd = new Date('2028-02-15T04:00:00Z');
    const billing = new BillingService(
      {
        currentPeriod: async () => ({
          limits: { ai_ask: 100 },
          currentPeriodStart,
          currentPeriodEnd,
        }),
      } as unknown as BillingRepository,
      new Clock(),
    );
    expect(await billing.currentAllowance('store-id', 'ai_ask')).toEqual({
      allowance: 100,
      periodStart: currentPeriodStart,
      periodEnd: currentPeriodEnd,
    });
    expect(await billing.currentAllowance('store-id', 'ai_content')).toMatchObject({
      allowance: 0,
    });
  });
  it('refuses an allowance read for a store with no subscription', async () => {
    const billing = new BillingService(
      { currentPeriod: async () => undefined } as unknown as BillingRepository,
      new Clock(),
    );
    await expect(billing.currentAllowance('store-id', 'ai_ask')).rejects.toMatchObject({
      code: 'SUBSCRIPTION_NOT_FOUND',
      status: 404,
    });
  });
});

describe('BillingService read-only mode', () => {
  function withStatus(status: string | undefined) {
    return new BillingService(
      { subscriptionStatus: async () => status } as unknown as BillingRepository,
      { now: () => now } as Clock,
    );
  }
  it('refuses writes with STORE_READ_ONLY only when the plan is read-only', async () => {
    await expect(withStatus('read_only').assertWritable('store-id')).rejects.toMatchObject({
      code: 'STORE_READ_ONLY',
      status: 402,
    });
    for (const status of ['active', 'trialing', 'past_due', 'cancelled', undefined])
      await expect(withStatus(status).assertWritable('store-id')).resolves.toBeUndefined();
  });
  it('defers background work five minutes while read-only and not otherwise', async () => {
    expect(await withStatus('read_only').deferIfReadOnly('store-id')).toEqual({
      delayUntil: now.getTime() + 5 * 60 * 1000,
    });
    expect(await withStatus('past_due').deferIfReadOnly('store-id')).toBeUndefined();
  });

  describe('schedulePlanChange', () => {
    type Current = {
      planId: string;
      pendingPlanName: string | null;
      billingCycle?: 'monthly' | 'quarterly' | 'yearly';
      pendingBillingCycle?: 'monthly' | 'quarterly' | 'yearly' | null;
    };
    function changing(subscription: Current) {
      const updates: object[] = [];
      const repository = {
        findPlan: async () => plan,
        currentSubscription: async () => ({
          id: 'subscription-id',
          billingCycle: 'monthly',
          pendingBillingCycle: null,
          pricePoisha: 349000,
          currentPeriodEnd: new Date('2026-12-10T00:00:00Z'),
          ...subscription,
        }),
        updateSubscription: async (_storeId: string, values: object) => {
          updates.push(values);
        },
      };
      const service = new BillingService(
        repository as unknown as BillingRepository,
        { now: () => now } as Clock,
        { run: (_storeId: string, work: () => Promise<unknown>) => work() } as StoreTransaction,
        { record: async () => undefined } as unknown as AuditService,
      );
      return { service, updates };
    }

    it('schedules the plan for the next bill without touching the current one', async () => {
      const { service, updates } = changing({ planId: 'other-plan', pendingPlanName: null });
      await service.schedulePlanChange('store-id', 'user-id', { planCode: 'growth' });
      expect(updates).toEqual([expect.objectContaining({ pendingPlanId: 'plan-id' })]);
    });

    it('refuses the plan the shop is already on', async () => {
      const { service } = changing({ planId: 'plan-id', pendingPlanName: null });
      await expect(
        service.schedulePlanChange('store-id', 'user-id', { planCode: 'growth' }),
      ).rejects.toMatchObject({
        code: 'PLAN_UNCHANGED',
      });
    });

    it('removes a waiting change when the current plan is chosen again', async () => {
      const { service, updates } = changing({ planId: 'plan-id', pendingPlanName: 'Pro' });
      await service.schedulePlanChange('store-id', 'user-id', { planCode: 'growth' });
      expect(updates).toEqual([expect.objectContaining({ pendingPlanId: null })]);
    });

    it('schedules a cycle change for the next renewal and quotes the quarterly bill with VAT', async () => {
      const { service, updates } = changing({ planId: 'plan-id', pendingPlanName: null });
      const result = await service.schedulePlanChange('store-id', 'user-id', {
        planCode: 'growth',
        billingCycle: 'quarterly',
      });
      expect(updates).toEqual([
        expect.objectContaining({ pendingPlanId: null, pendingBillingCycle: 'quarterly' }),
      ]);
      expect(result).toEqual({
        pendingPlanCode: null,
        pendingBillingCycle: 'quarterly',
        effectiveAt: '2026-12-10T00:00:00.000Z',
        nextBillPoisha: 1_083_645,
      });
    });

    it('keeps a waiting cycle change when only the plan is sent', async () => {
      const { service, updates } = changing({
        planId: 'other-plan',
        pendingPlanName: null,
        pendingBillingCycle: 'quarterly',
      });
      await service.schedulePlanChange('store-id', 'user-id', { planCode: 'growth' });
      expect(updates).toEqual([
        expect.objectContaining({ pendingPlanId: 'plan-id', pendingBillingCycle: 'quarterly' }),
      ]);
    });

    it('clears a waiting cycle change when the current cycle is chosen again', async () => {
      const { service, updates } = changing({
        planId: 'plan-id',
        pendingPlanName: null,
        pendingBillingCycle: 'yearly',
      });
      await service.schedulePlanChange('store-id', 'user-id', {
        planCode: 'growth',
        billingCycle: 'monthly',
      });
      expect(updates).toEqual([expect.objectContaining({ pendingBillingCycle: null })]);
    });
  });
});
