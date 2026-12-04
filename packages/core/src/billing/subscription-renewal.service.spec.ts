import { describe, expect, it } from 'vitest';

import type { DaklyEvent } from '@dakly/contracts/events/dakly-event';
import type { SubscriptionPaymentTerms } from '@dakly/contracts/payments';

import type { StaffAlertsService } from '../admin/staff-alerts.service';
import type { InvoicesService } from '../invoices/invoices.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { PaymentsService } from '../payments/payments.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { OutboxService } from '../platform/outbox/outbox.service';
import type { StoreClosureService } from '../stores/store-closure.service';
import type { BillingRepository, SubscriptionUpdate } from './billing.repository';
import { SubscriptionRenewalService } from './subscription-renewal.service';

const day = 24 * 60 * 60 * 1000;
const due = new Date('2028-02-10T04:00:00Z');
type Row = NonNullable<Awaited<ReturnType<BillingRepository['lockForRenewal']>>>;
const base: Row = {
  id: 'subscription-id',
  status: 'active',
  billingCycle: 'monthly',
  pendingBillingCycle: null,
  planId: 'growth',
  pricePoisha: 349000,
  plan: { monthlyPricePoisha: 349000 },
  pendingPlan: null,
  pendingPricePoisha: null,
  priceChangeStartsAt: null,
  coupon: null,
  couponEndsAt: null,
  currentPeriodStart: new Date(due.getTime() - 31 * day),
  currentPeriodEnd: due,
  isCancellationScheduled: false,
  pastDueSince: null,
  renewalAttempts: 0,
  nextRenewalAttemptAt: null,
  lastPaymentIntentId: null,
};

function setup(
  row: Partial<Row>,
  now: Date,
  payment?: {
    amountPoisha: number;
    succeededAt?: Date;
    createdAt?: Date;
    invoiceId?: string;
    subscriptionTerms?: SubscriptionPaymentTerms;
  },
  window: Awaited<ReturnType<StoreClosureService['subscriptionPaymentWindow']>> = {
    accepting: true,
    after: undefined,
  },
) {
  const updates: SubscriptionUpdate[] = [];
  const events: DaklyEvent[] = [];
  const alerts: { id: string; text: string }[] = [];
  const invoices: object[] = [];
  const review: string[] = [];
  const notifications: {
    storeId: string;
    notice: Parameters<NotificationsService['notifyOwner']>[1];
  }[] = [];
  const linked: { intentId: string; invoiceId: string }[] = [];
  const service = new SubscriptionRenewalService(
    {
      lockForRenewal: async () => ({ ...base, ...row }),
      updateSubscription: async (_storeId: string, values: SubscriptionUpdate) => {
        updates.push(values);
      },
    } as unknown as BillingRepository,
    {
      succeededSubscriptionPayment: async () =>
        payment && { gateway: 'nagad', createdAt: due, ...payment },
      flagSubscriptionUpgradeForReview: async (_storeId: string, id: string) => {
        review.push(id);
      },
      linkSubscriptionInvoice: async (_storeId: string, intentId: string, invoiceId: string) => {
        linked.push({ intentId, invoiceId });
      },
    } as unknown as PaymentsService,
    {
      run: (_storeId: string, work: () => Promise<unknown>) => work(),
      runLocked: (_storeId: string, work: () => Promise<unknown>) => work(),
    } as StoreTransaction,
    { now: () => now } as Clock,
    {
      publish: async (event: DaklyEvent) => {
        events.push(event);
      },
    } as unknown as OutboxService,
    {
      notify: async (id: string, text: string) => {
        alerts.push({ id, text });
        return true;
      },
    } as unknown as StaffAlertsService,
    {
      issuePaidSubscriptionInvoice: async (_storeId: string, input: object) => {
        invoices.push(input);
        return 'issued-invoice';
      },
    } as unknown as InvoicesService,
    {
      notifyOwner: async (
        storeId: string,
        notice: Parameters<NotificationsService['notifyOwner']>[1],
      ) => {
        notifications.push({ storeId, notice });
        return true;
      },
    } as NotificationsService,
    { subscriptionPaymentWindow: async () => window } as StoreClosureService,
  );
  return { service, updates, events, alerts, invoices, linked, review, notifications };
}

describe('SubscriptionRenewalService.renew', () => {
  it('does nothing before the period ends', async () => {
    const { service, updates } = setup({}, new Date(due.getTime() - day));
    await service.renew('store-id');
    expect(updates).toEqual([]);
  });

  it('rolls a free plan into the next period without a payment', async () => {
    const { service, updates, events, notifications } = setup({ pricePoisha: 0 }, due);
    await service.renew('store-id');
    expect(updates[0]).toMatchObject({
      status: 'active',
      currentPeriodStart: due,
      currentPeriodEnd: new Date('2028-03-10T04:00:00Z'),
    });
    expect(events.map((event) => event.type)).toEqual(['subscription.renewed']);
    expect(notifications).toEqual([]);
  });

  it('rolls a plan fully covered by a coupon without a payment', async () => {
    const coupon = { kind: 'percent', discountPercent: 100, discountAmountPoisha: null } as const;
    const { service, updates } = setup({ coupon }, due);
    await service.renew('store-id');
    expect(updates[0]).toMatchObject({ status: 'active', currentPeriodPricePoisha: 349000 });
  });

  it('marks an unpaid plan past due and schedules the first retry for day 1', async () => {
    const { service, updates, events, notifications } = setup(
      {},
      new Date(due.getTime() + 6 * 60 * 60 * 1000),
    );
    await service.renew('store-id');
    expect(updates[0]).toMatchObject({
      status: 'past_due',
      pastDueSince: due,
      nextRenewalAttemptAt: new Date(due.getTime() + day),
    });
    expect(events[0]).toMatchObject({ type: 'subscription.past_due', payload: { attempt: 0 } });
    expect(notifications).toEqual([
      {
        storeId: 'store-id',
        notice: expect.objectContaining({
          type: 'subscription.past_due',
          category: 'billing',
          actionUrl: '/billing',
          dedupeKey: `subscription:subscription-id:${due.toISOString()}:0`,
        }),
      },
    ]);
  });

  it('cancels a plan whose cancellation was scheduled', async () => {
    const { service, updates } = setup({ isCancellationScheduled: true }, due);
    await service.renew('store-id');
    expect(updates[0]).toMatchObject({ status: 'cancelled' });
  });

  it('retries on days 1, 3 and 5 and goes read-only on day 8', async () => {
    const steps = [
      { attempts: 0, nextDay: 3, type: 'subscription.past_due' },
      { attempts: 1, nextDay: 5, type: 'subscription.past_due' },
      { attempts: 2, nextDay: 8, type: 'subscription.past_due' },
      { attempts: 3, nextDay: null, type: 'subscription.read_only' },
    ] as const;
    for (const { attempts, nextDay, type } of steps) {
      const days = [1, 3, 5, 8][attempts] ?? 0;
      const attemptAt = new Date(due.getTime() + days * day);
      const { service, updates, events, notifications } = setup(
        {
          status: 'past_due',
          pastDueSince: due,
          renewalAttempts: attempts,
          nextRenewalAttemptAt: attemptAt,
        },
        attemptAt,
      );
      await service.renew('store-id');
      expect(updates[0]?.nextRenewalAttemptAt).toEqual(
        nextDay === null ? null : new Date(due.getTime() + nextDay * day),
      );
      expect(updates[0]?.status).toBe(type === 'subscription.read_only' ? 'read_only' : 'past_due');
      expect(events[0]?.type).toBe(type);
      expect(notifications).toEqual([
        {
          storeId: 'store-id',
          notice: expect.objectContaining({
            type,
            category: 'billing',
            actionUrl: '/billing',
            dedupeKey: `subscription:subscription-id:${due.toISOString()}:${nextDay === null ? 'read-only' : attempts + 1}`,
          }),
        },
      ]);
    }
  });

  it('waits for a retry that is not due yet', async () => {
    const { service, updates } = setup(
      {
        status: 'past_due',
        pastDueSince: due,
        nextRenewalAttemptAt: new Date(due.getTime() + day),
      },
      due,
    );
    await service.renew('store-id');
    expect(updates).toEqual([]);
  });
});

describe('SubscriptionRenewalService.applyPayment', () => {
  it.each([
    { accepting: false } as const,
    { accepting: true, after: new Date(due.getTime() + day) } as const,
  ])(
    'keeps a verified payment for manual reconciliation when its checkout predates recovery',
    async (window) => {
      const { service, updates, alerts, invoices, linked } = setup(
        { status: 'read_only' },
        new Date(due.getTime() + 2 * day),
        { amountPoisha: 401350, createdAt: due, succeededAt: new Date(due.getTime() + 2 * day) },
        window,
      );
      await service.applyPayment('store-id', 'late-intent');
      expect(updates).toEqual([]);
      expect(invoices).toEqual([]);
      expect(linked).toEqual([]);
      expect(alerts).toEqual([expect.objectContaining({ id: 'subscription-closure-late-intent' })]);
    },
  );

  it('applies a fresh post-recovery checkout to a read-only subscription', async () => {
    const { service, updates, linked } = setup(
      { status: 'read_only' },
      new Date(due.getTime() + 2 * day),
      { amountPoisha: 401350, createdAt: new Date(due.getTime() + day) },
      { accepting: true, after: due },
    );
    await service.applyPayment('store-id', 'new-intent');
    expect(updates).toContainEqual(expect.objectContaining({ status: 'active' }));
    expect(linked).toEqual([{ intentId: 'new-intent', invoiceId: 'issued-invoice' }]);
  });

  it('applies a verified upgrade within the same period and invoices the difference', async () => {
    const now = new Date(due.getTime() - day);
    const { service, updates, invoices, linked } = setup(
      {
        status: 'past_due',
        pendingPlan: { id: 'starter', monthlyPricePoisha: 149_000 },
      },
      new Date(due.getTime() + day),
      {
        amountPoisha: 23_000,
        succeededAt: now,
        subscriptionTerms: {
          periodEnd: due.toISOString(),
          planId: 'business',
          billingCycle: 'monthly',
          upgrade: { fromPlanId: 'growth', pricePoisha: 649_000, subtotalPoisha: 20_000 },
        },
      },
    );
    await service.applyPayment('store-id', 'upgrade-intent');
    expect(updates).toEqual([
      expect.objectContaining({
        planId: 'business',
        currentPeriodPricePoisha: 649_000,
        lastPaymentIntentId: 'upgrade-intent',
      }),
    ]);
    expect(updates[0]).not.toHaveProperty('currentPeriodEnd');
    expect(updates[0]).not.toHaveProperty('pendingPlanId');
    expect(invoices).toEqual([
      expect.objectContaining({
        planId: 'business',
        periodEnd: due,
        periodStart: now,
        subtotalPoisha: 20_000,
        vatPoisha: 3_000,
      }),
    ]);
    expect(linked).toEqual([{ intentId: 'upgrade-intent', invoiceId: 'issued-invoice' }]);
  });

  it('alerts staff if an upgrade payment arrives after the quoted period', async () => {
    const now = new Date(due.getTime() + day);
    const { service, updates, alerts, invoices, review } = setup({}, now, {
      amountPoisha: 23_000,
      succeededAt: now,
      subscriptionTerms: {
        periodEnd: due.toISOString(),
        planId: 'business',
        billingCycle: 'monthly',
        upgrade: { fromPlanId: 'growth', pricePoisha: 649_000, subtotalPoisha: 20_000 },
      },
    });
    await service.applyPayment('store-id', 'expired-upgrade');
    expect(updates).toEqual([]);
    expect(invoices).toEqual([]);
    expect(review).toEqual(['expired-upgrade']);
    expect(alerts).toEqual([expect.objectContaining({ id: 'subscription-stale-expired-upgrade' })]);
  });

  it('starts the next period and ends read-only mode', async () => {
    const now = new Date(due.getTime() + 9 * day);
    const { service, updates, events, invoices, linked } = setup(
      { status: 'read_only', pastDueSince: due },
      now,
      {
        amountPoisha: 401350,
        subscriptionTerms: {
          periodEnd: due.toISOString(),
          planId: 'growth',
          billingCycle: 'monthly',
        },
      },
    );
    await service.applyPayment('store-id', 'intent-id');
    expect(updates[0]).toMatchObject({
      status: 'active',
      currentPeriodStart: now,
      pastDueSince: null,
      readOnlySince: null,
      nextRenewalAttemptAt: null,
      lastPaymentIntentId: 'intent-id',
    });
    expect(events.map((event) => event.type)).toEqual(['subscription.renewed']);
    expect(invoices).toEqual([
      expect.objectContaining({ subtotalPoisha: 349000, vatPoisha: 52350, planId: 'growth' }),
    ]);
    expect(linked).toEqual([{ intentId: 'intent-id', invoiceId: 'issued-invoice' }]);
  });

  it('raises a staff alert when a paid checkout belongs to an earlier period', async () => {
    const { service, updates, invoices, alerts } = setup({}, due, {
      amountPoisha: 401350,
      subscriptionTerms: {
        periodEnd: new Date(due.getTime() - day).toISOString(),
        planId: 'growth',
        billingCycle: 'monthly',
      },
    });
    await service.applyPayment('store-id', 'older-intent');
    expect(updates).toEqual([]);
    expect(invoices).toEqual([]);
    expect(alerts[0]?.id).toBe('subscription-stale-older-intent');
  });

  it('keeps the period start on the due date when the plan is paid early', async () => {
    const { service, updates } = setup({}, new Date(due.getTime() - 2 * day), {
      amountPoisha: 401350,
    });
    await service.applyPayment('store-id', 'intent-id');
    expect(updates[0]).toMatchObject({ currentPeriodStart: due });
  });

  it('applies the same payment once', async () => {
    const { service, updates } = setup({ lastPaymentIntentId: 'intent-id' }, due, {
      amountPoisha: 401350,
    });
    await service.applyPayment('store-id', 'intent-id');
    expect(updates).toEqual([]);
  });

  it('does not renew again when an older payment already has an invoice', async () => {
    const { service, updates, invoices } = setup({ lastPaymentIntentId: 'newer-intent' }, due, {
      amountPoisha: 401350,
      invoiceId: 'older-invoice',
    });
    await service.applyPayment('store-id', 'older-intent');
    expect(updates).toEqual([]);
    expect(invoices).toEqual([]);
  });

  it('ignores a payment that is not a plan payment', async () => {
    const { service, updates } = setup({}, due, undefined);
    await service.applyPayment('store-id', 'intent-id');
    expect(updates).toEqual([]);
  });

  it('tells staff about a payment below the price and leaves the plan unchanged', async () => {
    const { service, updates, alerts } = setup({}, due, { amountPoisha: 100000 });
    await service.applyPayment('store-id', 'intent-id');
    expect(updates).toEqual([]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.id).toBe('subscription-underpaid-intent-id');
    expect(alerts[0]?.text).toContain('paid 100000 poisha, due 401350 poisha');
  });

  it('charges the price of a scheduled plan change', async () => {
    const pendingPlan = { id: 'pro', monthlyPricePoisha: 699000 };
    const { service, updates } = setup({ pendingPlan }, due, { amountPoisha: 804850 });
    await service.applyPayment('store-id', 'intent-id');
    expect(updates[0]).toMatchObject({
      planId: 'pro',
      currentPeriodPricePoisha: 699000,
      pendingPlanId: null,
    });
  });

  it('starts a quarterly period at the quarterly price and ends it three months later', async () => {
    const { service, updates, invoices } = setup({ pendingBillingCycle: 'quarterly' }, due, {
      amountPoisha: 1_083_645,
    });
    await service.applyPayment('store-id', 'intent-id');
    expect(updates[0]).toMatchObject({
      billingCycle: 'quarterly',
      pendingBillingCycle: null,
      currentPeriodPricePoisha: 942_300,
      currentPeriodEnd: new Date('2028-05-10T04:00:00Z'),
    });
    expect(invoices[0]).toMatchObject({
      billingCycle: 'quarterly',
      periodEnd: new Date('2028-05-10T04:00:00Z'),
      subtotalPoisha: 942_300,
    });
  });

  it('keeps a quarterly subscription on three-month periods when it renews', async () => {
    const { service, updates } = setup({ billingCycle: 'quarterly', pricePoisha: 942_300 }, due, {
      amountPoisha: 1_083_645,
    });
    await service.applyPayment('store-id', 'intent-id');
    expect(updates[0]).toMatchObject({
      billingCycle: 'quarterly',
      currentPeriodEnd: new Date('2028-05-10T04:00:00Z'),
    });
  });

  it('refuses a monthly payment for a bill that moved to the quarterly price', async () => {
    const { service, updates, alerts } = setup({ pendingBillingCycle: 'quarterly' }, due, {
      amountPoisha: 401_350,
    });
    await service.applyPayment('store-id', 'intent-id');
    expect(updates).toEqual([]);
    expect(alerts[0]?.text).toContain('due 1083645 poisha');
  });
});
