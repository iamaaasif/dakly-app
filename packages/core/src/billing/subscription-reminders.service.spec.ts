import { describe, expect, it, vi } from 'vitest';

import type { UsersService } from '../auth/users.service';
import type { EmailService } from '../email/email.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { ValkeyClient } from '../platform/cache/valkey-client';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { StoresService } from '../stores/stores.service';
import type { TeamService } from '../team/team.service';
import type { BillingRepository } from './billing.repository';
import { SubscriptionRemindersService } from './subscription-reminders.service';

const dueAt = new Date('2026-12-04T04:00:00Z');
const beforeDue = new Date('2026-12-01T04:00:00Z');
const occurrence = new Date('2026-12-05T04:00:00Z');

function setup(status = 'past_due', emailVerified = true, now = beforeDue) {
  const subscription = {
    id: 'subscription',
    currentPeriodEnd: dueAt,
    status,
    isCancellationScheduled: false,
    billingCycle: 'monthly',
    pendingBillingCycle: null,
    planId: 'plan',
    pricePoisha: 100_00,
    plan: { monthlyPricePoisha: 100_00 },
    pendingPlan: null,
    pendingPricePoisha: null,
    priceChangeStartsAt: null,
    coupon: null,
    couponEndsAt: null,
  };
  const repository = {
    currentSubscription: vi.fn(async () => subscription),
    lockForRenewal: vi.fn(async () => subscription),
  };
  const team = { enabledOwnerId: vi.fn(async () => 'owner') };
  const users = {
    profile: vi.fn(async () => ({ email: 'owner@example.test', isEmailVerified: emailVerified })),
  };
  const email = { send: vi.fn<EmailService['send']>(async () => undefined) };
  const notices = { notifyOwner: vi.fn(async () => true) };
  const claims = new Map<string, string>();
  const valkey = {
    connection: {
      get: vi.fn(async (key: string) => claims.get(key) ?? null),
      set: vi.fn(async (key: string, token: string) => {
        if (claims.has(key)) return null;
        claims.set(key, token);
        return 'OK';
      }),
      eval: vi.fn(
        async (_script: string, _keys: number, key: string, token: string, retention: number) => {
          if (claims.get(key) !== token) return 0;
          if (retention) claims.set(key, 'sent');
          else claims.delete(key);
          return 1;
        },
      ),
    },
  };
  let transactionOpen = false;
  const transaction = {
    async run(_storeId: string, work: () => Promise<unknown>) {
      transactionOpen = true;
      try {
        return await work();
      } finally {
        transactionOpen = false;
      }
    },
    isOpen: () => transactionOpen,
  };
  const stores = { contactDetails: async () => ({ name: 'River Shop' }) };
  const service = new SubscriptionRemindersService(
    repository as unknown as BillingRepository,
    team as unknown as TeamService,
    users as unknown as UsersService,
    email as unknown as EmailService,
    notices as unknown as NotificationsService,
    valkey as unknown as ValkeyClient,
    { now: () => now } as Clock,
    transaction as StoreTransaction,
    stores as unknown as StoresService,
    'https://shop.example.test',
  );
  return { service, subscription, users, email, notices, claims, transaction };
}

describe('SubscriptionRemindersService', () => {
  it('emails the verified owner once per past-due step, including overlapping deliveries', async () => {
    const { service, users, email } = setup();
    await Promise.allSettled([
      service.sendDunning('shop', 'subscription', occurrence, 1),
      service.sendDunning('shop', 'subscription', occurrence, 1),
    ]);
    await service.sendDunning('shop', 'subscription', occurrence, 1);
    expect(users.profile).toHaveBeenCalledWith('owner');
    expect(email.send).toHaveBeenCalledExactlyOnceWith({
      to: 'owner@example.test',
      subject: 'Your Dakly plan payment is due',
      text: expect.stringContaining('https://shop.example.test/billing'),
    });
    await service.sendDunning('shop', 'subscription', occurrence, 2);
    expect(email.send).toHaveBeenCalledTimes(2);
  });

  it('sends the read-only notice with a billing link', async () => {
    const { service, email } = setup('read_only');
    await service.sendDunning('shop', 'subscription', occurrence, 'read-only');
    expect(email.send).toHaveBeenCalledExactlyOnceWith({
      to: 'owner@example.test',
      subject: 'Your Dakly shop is read-only',
      text: expect.stringContaining('https://shop.example.test/billing'),
    });
  });

  it('releases a failed delivery so a retry can send the email', async () => {
    const { service, email } = setup();
    email.send.mockRejectedValueOnce(new Error('delivery failed'));
    await expect(service.sendDunning('shop', 'subscription', occurrence, 1)).rejects.toThrow(
      'delivery failed',
    );
    await service.sendDunning('shop', 'subscription', occurrence, 1);
    expect(email.send).toHaveBeenCalledTimes(2);
  });

  it('retries a stalled delivery if the previous worker still has a live claim', async () => {
    const { service, email, claims } = setup();
    const key = `billing-reminder-email:shop:subscription:subscription:${dueAt.toISOString()}:1`;
    claims.set(key, 'previous worker');
    await expect(service.sendDunning('shop', 'subscription', occurrence, 1)).rejects.toMatchObject({
      code: 'SUBSCRIPTION_REMINDER_IN_PROGRESS',
    });
    expect(email.send).not.toHaveBeenCalled();

    claims.delete(key);
    await service.sendDunning('shop', 'subscription', occurrence, 1);
    expect(email.send).toHaveBeenCalledOnce();
  });

  it('skips an unverified address and a notice for a paid billing period', async () => {
    const unverified = setup('past_due', false);
    await unverified.service.sendDunning('shop', 'subscription', occurrence, 1);
    expect(unverified.email.send).not.toHaveBeenCalled();

    const paid = setup();
    paid.subscription.currentPeriodEnd = new Date('2027-01-04T04:00:00Z');
    await paid.service.sendDunning('shop', 'subscription', occurrence, 1);
    expect(paid.email.send).not.toHaveBeenCalled();
  });

  it('reminds an owner three days before a paid period ends with the Dhaka due date and a billing link', async () => {
    const { service, email, notices, transaction } = setup('active');
    notices.notifyOwner.mockImplementationOnce(async () => {
      expect(transaction.isOpen()).toBe(true);
      return true;
    });
    email.send.mockImplementationOnce(async () => {
      expect(transaction.isOpen()).toBe(false);
    });
    await service.remindBeforeDue('shop');
    expect(notices.notifyOwner).toHaveBeenCalledExactlyOnceWith('shop', {
      type: 'subscription.payment_upcoming',
      category: 'billing',
      dedupeKey: `subscription:subscription:${dueAt.toISOString()}:upcoming`,
      title: 'Your Dakly plan payment is due soon',
      body: expect.stringContaining('4 December 2026'),
      actionUrl: '/billing',
    });
    expect(email.send).toHaveBeenCalledExactlyOnceWith({
      to: 'owner@example.test',
      subject: 'Your Dakly plan payment is due soon',
      text: expect.stringContaining(
        'Switch to River Shop in Dakly and open Billing: https://shop.example.test/billing',
      ),
    });
    await service.remindBeforeDue('shop');
    expect(email.send).toHaveBeenCalledTimes(1);
  });

  it('still notifies in-app when the owner has no verified email', async () => {
    const { service, email, notices } = setup('trialing', false);
    await service.remindBeforeDue('shop');
    expect(notices.notifyOwner).toHaveBeenCalledTimes(1);
    expect(email.send).not.toHaveBeenCalled();
  });

  it.each([
    ['already due', dueAt, false, 100_00],
    ['more than three days away', beforeDue, false, 100_00],
    ['cancelled at period end', beforeDue, true, 100_00],
    ['a free renewal', beforeDue, false, 0],
  ])('skips the upcoming reminder when %s', async (scenario, now, cancelled, price) => {
    const { service, subscription, notices, email } = setup('active', true, now);
    if (scenario === 'more than three days away')
      subscription.currentPeriodEnd = new Date(dueAt.getTime() + 1);
    subscription.isCancellationScheduled = cancelled;
    subscription.pricePoisha = price;
    await service.remindBeforeDue('shop');
    expect(notices.notifyOwner).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });
});
