import { describe, expect, it, vi } from 'vitest';

import type { PaymentGateway } from '@dakly/providers/payment/payment-driver';

import type { BillingPaymentStartService } from '../payments/billing-payment-start.service';
import { PaymentsService } from '../payments/payments.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { BillingRepository } from './billing.repository';
import { SubscriptionCheckoutService } from './subscription-checkout.service';

const now = new Date('2026-12-03T03:00:00Z');
const periodEnd = new Date('2026-12-02T03:00:00Z');
const redirectUrl = 'https://example.com/nagad';

function checkout() {
  let inTransaction = false;
  const create = vi.fn(async () => ({ id: 'intent' }));
  const find = vi.fn<PaymentsService['subscriptionCheckout']>().mockResolvedValue(undefined);
  const abandon = vi.fn(async () => undefined);
  const lockForRenewal = vi.fn(async () => ({
    status: 'read_only',
    pricePoisha: 149_000,
    planId: 'starter',
    billingCycle: 'monthly',
    currentPeriodEnd: periodEnd,
    coupon: null,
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
    async run<T>(_storeId: string, work: () => Promise<T>) {
      inTransaction = true;
      try {
        return await work();
      } finally {
        inTransaction = false;
      }
    },
  };
  const service = new SubscriptionCheckoutService(
    { lockForRenewal } as unknown as BillingRepository,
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
  );
  return { service, create, start, find, lockForRenewal, abandon };
}

describe('SubscriptionCheckoutService', () => {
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
