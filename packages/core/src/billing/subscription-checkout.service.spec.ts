import { describe, expect, it, vi } from 'vitest';

import type { PaymentGateway } from '@dakly/providers/payment/payment-driver';

import type { BillingPaymentStartService } from '../payments/billing-payment-start.service';
import { PaymentsService } from '../payments/payments.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { StoreClosureService } from '../stores/store-closure.service';
import type { BillingRepository } from './billing.repository';
import { SubscriptionCheckoutService } from './subscription-checkout.service';

const now = new Date('2026-12-03T03:00:00Z');
const periodEnd = new Date('2026-12-02T03:00:00Z');
const redirectUrl = 'https://example.com/nagad';

function checkout(
  window: Awaited<ReturnType<StoreClosureService['subscriptionPaymentWindow']>> = {
    accepting: true,
    after: undefined,
  },
) {
  let inTransaction = false;
  const create = vi.fn(async () => ({ id: 'intent' }));
  const find = vi.fn<PaymentsService['subscriptionCheckout']>().mockResolvedValue(undefined);
  const abandon = vi.fn(async () => undefined);
  const findPlan = vi.fn(async () => ({
    id: 'growth',
    kind: 'plan',
    isPublic: true,
    retiredAt: null,
    monthlyPricePoisha: 349_000,
  }));
  const lockForRenewal = vi.fn(async () => ({
    status: 'read_only',
    pricePoisha: 149_000,
    planId: 'starter',
    billingCycle: 'monthly',
    currentPeriodStart: new Date('2026-11-02T03:00:00Z'),
    currentPeriodEnd: periodEnd,
    coupon: null as { kind: 'percent'; discountPercent: number; discountAmountPoisha: null } | null,
    couponEndsAt: null as Date | null,
    plan: { monthlyPricePoisha: 149_000 },
    pendingPlan: null,
    pendingPricePoisha: null,
    priceChangeStartsAt: null,
    pendingBillingCycle: null,
    isCancellationScheduled: false,
  }));
  const start = vi.fn(async () => {
    expect(inTransaction).toBe(false);
    return redirectUrl;
  });
  const transaction = {
    async runLocked<T>(_storeId: string, work: () => Promise<T>) {
      inTransaction = true;
      try {
        return await work();
      } finally {
        inTransaction = false;
      }
    },
  };
  const service = new SubscriptionCheckoutService(
    { lockForRenewal, findPlan } as unknown as BillingRepository,
    {
      create,
      subscriptionCheckout: find,
      requireAvailableGateway: (gateway: PaymentGateway) =>
        PaymentsService.prototype.requireAvailableGateway(gateway),
      abandonSubscriptionCheckout: abandon,
    } as unknown as PaymentsService,
    { start } as unknown as BillingPaymentStartService,
    transaction as StoreTransaction,
    { now: () => now } as Clock,
    'https://shop.example.com',
    { subscriptionPaymentWindow: async () => window } as StoreClosureService,
  );
  return { service, create, start, find, lockForRenewal, abandon };
}

describe('SubscriptionCheckoutService', () => {
  it('cannot start or reuse a checkout during closure', async () => {
    const { service, create, find, start } = checkout({ accepting: false });
    await expect(service.start('store', 'owner', { gateway: 'nagad' })).rejects.toMatchObject({
      code: 'SUBSCRIPTION_CHECKOUT_STORE_CLOSING',
    });
    expect(find).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it('requests only post-recovery checkout intents', async () => {
    const { service, find, create } = checkout({ accepting: true, after: periodEnd });
    await service.start('store', 'owner', { gateway: 'nagad' });
    expect(find).toHaveBeenCalledWith('store', now, periodEnd);
    expect(create).toHaveBeenCalledOnce();
  });

  it('charges a read-only shop the server-calculated bill including VAT', async () => {
    const { service, create } = checkout();
    await expect(service.start('store', 'owner', { gateway: 'nagad' })).resolves.toEqual({
      redirectUrl,
    });
    expect(create).toHaveBeenCalledWith(
      'store',
      expect.objectContaining({
        gateway: 'nagad',
        flow: 'billing',
        purpose: 'subscription',
        amountPoisha: 171_350,
      }),
      'owner',
      expect.objectContaining({ periodEnd: periodEnd.toISOString(), planId: 'starter' }),
    );
  });

  it('charges the remaining part of an active period at the plan price difference', async () => {
    const { service, create, lockForRenewal } = checkout();
    const current = await lockForRenewal();
    const activeEnd = new Date('2026-12-18T03:00:00Z');
    lockForRenewal.mockResolvedValueOnce({
      ...current,
      status: 'active',
      currentPeriodStart: new Date('2026-11-18T03:00:00Z'),
      currentPeriodEnd: activeEnd,
    });
    await expect(
      service.start('store', 'owner', { gateway: 'nagad', upgradePlanCode: 'growth' }),
    ).resolves.toEqual({ redirectUrl });
    expect(create).toHaveBeenCalledWith(
      'store',
      expect.objectContaining({ amountPoisha: 115_000, gateway: 'nagad', purpose: 'subscription' }),
      'owner',
      expect.objectContaining({
        periodEnd: activeEnd.toISOString(),
        planId: 'growth',
        upgrade: { fromPlanId: 'starter', pricePoisha: 349_000, subtotalPoisha: 100_000 },
      }),
    );
  });

  it('previews the upgrade without creating an intent and honours the confirmed amount', async () => {
    const { service, create, lockForRenewal } = checkout();
    lockForRenewal.mockResolvedValue({
      ...(await lockForRenewal()),
      status: 'active',
      currentPeriodStart: new Date('2026-11-18T03:00:00Z'),
      currentPeriodEnd: new Date('2026-12-18T03:00:00Z'),
    });
    await expect(service.previewUpgrade('store', 'growth')).resolves.toMatchObject({
      remainingPricePoisha: 174_500,
      unusedCreditPoisha: 74_500,
      vatPoisha: 15_000,
      amountPoisha: 115_000,
    });
    await expect(
      service.start('store', 'owner', {
        gateway: 'nagad',
        upgradePlanCode: 'growth',
        maximumAmountPoisha: 100_000,
      }),
    ).rejects.toMatchObject({ code: 'SUBSCRIPTION_UPGRADE_QUOTE_CHANGED' });
    expect(create).not.toHaveBeenCalled();
  });

  it('uses the period coupon even when it ends before upgrade checkout', async () => {
    const { service, create, lockForRenewal } = checkout();
    lockForRenewal.mockResolvedValueOnce({
      ...(await lockForRenewal()),
      status: 'active',
      currentPeriodStart: new Date('2026-11-18T03:00:00Z'),
      currentPeriodEnd: new Date('2026-12-18T03:00:00Z'),
      coupon: { kind: 'percent', discountPercent: 50, discountAmountPoisha: null },
      couponEndsAt: new Date('2026-12-02T03:00:00Z'),
    });
    await service.start('store', 'owner', { gateway: 'nagad', upgradePlanCode: 'growth' });
    expect(create).toHaveBeenCalledWith(
      'store',
      expect.objectContaining({ amountPoisha: 57_500 }),
      'owner',
      expect.anything(),
    );
  });

  it('resumes the reserved upgrade when the remaining time changes its current quote', async () => {
    const { service, create, find, lockForRenewal } = checkout();
    const deadline = new Date('2026-12-18T03:00:00Z');
    lockForRenewal.mockResolvedValueOnce({
      ...(await lockForRenewal()),
      status: 'active',
      currentPeriodStart: new Date('2026-11-18T03:00:00Z'),
      currentPeriodEnd: deadline,
    });
    type Intent = NonNullable<Awaited<ReturnType<PaymentsService['subscriptionCheckout']>>>;
    find.mockResolvedValueOnce({
      status: 'pending',
      redirectUrl,
      amountPoisha: 115_001,
      subscriptionTerms: {
        periodEnd: deadline.toISOString(),
        planId: 'growth',
        billingCycle: 'monthly',
        upgrade: { fromPlanId: 'starter', pricePoisha: 349_000, subtotalPoisha: 100_001 },
      },
    } as Intent);
    await expect(
      service.start('store', 'owner', { gateway: 'nagad', upgradePlanCode: 'growth' }),
    ).resolves.toEqual({ redirectUrl });
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps a matching checkout payable when a fresh prorated amount rounds to zero', async () => {
    const { service, create, find, lockForRenewal } = checkout();
    const deadline = new Date(now.getTime() + 1);
    lockForRenewal.mockResolvedValue({
      ...(await lockForRenewal()),
      status: 'active',
      currentPeriodStart: new Date('2026-11-03T03:00:00Z'),
      currentPeriodEnd: deadline,
    });
    type Intent = NonNullable<Awaited<ReturnType<PaymentsService['subscriptionCheckout']>>>;
    const pending = {
      status: 'pending',
      redirectUrl,
      amountPoisha: 15,
      createdAt: new Date(now.getTime() - 5 * 60_000),
      subscriptionTerms: {
        periodEnd: deadline.toISOString(),
        planId: 'growth',
        billingCycle: 'monthly',
        upgrade: { fromPlanId: 'starter', pricePoisha: 349_000, subtotalPoisha: 13 },
      },
    } as Intent;
    find.mockResolvedValue(pending);
    await expect(service.previewUpgrade('store', 'growth')).resolves.toMatchObject({
      amountPoisha: 15,
    });
    await expect(
      service.start('store', 'owner', {
        gateway: 'nagad',
        upgradePlanCode: 'growth',
        maximumAmountPoisha: 15,
      }),
    ).resolves.toEqual({ redirectUrl });
    find.mockResolvedValueOnce({ ...pending, status: 'created', amountPoisha: 500 });
    await expect(
      service.start('store', 'owner', {
        gateway: 'nagad',
        upgradePlanCode: 'growth',
        maximumAmountPoisha: 15,
      }),
    ).rejects.toMatchObject({ code: 'SUBSCRIPTION_PAYMENT_PENDING' });
    expect(create).not.toHaveBeenCalled();
  });

  it('does not reserve an upgrade while a subscription is read-only', async () => {
    const { service, create } = checkout();
    await expect(
      service.start('store', 'owner', { gateway: 'nagad', upgradePlanCode: 'growth' }),
    ).rejects.toMatchObject({ code: 'SUBSCRIPTION_UPGRADE_NOT_AVAILABLE' });
    expect(create).not.toHaveBeenCalled();
  });

  it.each(['bkash', 'city_bank'] as const)(
    'rejects %s before reserving a payment',
    async (gateway) => {
      const { service, create } = checkout();
      await expect(service.start('store', 'owner', { gateway })).rejects.toMatchObject({
        code: 'PAYMENT_GATEWAY_COMING_SOON',
      });
      expect(create).not.toHaveBeenCalled();
    },
  );

  it('reuses a pending redirect and declines to start a second payment', async () => {
    const { service, create, find, start } = checkout();
    type Intent = NonNullable<Awaited<ReturnType<PaymentsService['subscriptionCheckout']>>>;
    find.mockResolvedValueOnce({
      status: 'pending',
      redirectUrl,
      amountPoisha: 171_350,
      subscriptionTerms: {
        periodEnd: periodEnd.toISOString(),
        planId: 'starter',
        billingCycle: 'monthly',
      },
    } as Intent);
    find.mockResolvedValueOnce({ status: 'created' } as Intent);
    await expect(service.start('store', 'owner', { gateway: 'nagad' })).resolves.toEqual({
      redirectUrl,
    });
    await expect(service.start('store', 'owner', { gateway: 'nagad' })).rejects.toMatchObject({
      code: 'SUBSCRIPTION_PAYMENT_PENDING',
    });
    expect(create).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
  });

  it('releases the reservation if Nagad checkout cannot open', async () => {
    const { service, start, abandon } = checkout();
    start.mockRejectedValueOnce(new Error('Gateway unavailable'));
    await expect(service.start('store', 'owner', { gateway: 'nagad' })).rejects.toThrow(
      'Gateway unavailable',
    );
    expect(abandon).toHaveBeenCalledWith('store', 'intent');
  });
});
