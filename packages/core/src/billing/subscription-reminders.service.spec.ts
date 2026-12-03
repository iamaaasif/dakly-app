import { describe, expect, it, vi } from 'vitest';

import type { UsersService } from '../auth/users.service';
import type { EmailService } from '../email/email.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { ValkeyClient } from '../platform/cache/valkey-client';
import type { Clock } from '../platform/clock';
import type { TeamService } from '../team/team.service';
import type { BillingRepository } from './billing.repository';
import { SubscriptionRemindersService } from './subscription-reminders.service';

const dueAt = new Date('2026-12-04T04:00:00Z');
const beforeDue = new Date('2026-12-03T04:00:00Z');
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
  const service = new SubscriptionRemindersService(
    repository as unknown as BillingRepository,
    team as unknown as TeamService,
    users as unknown as UsersService,
    email as unknown as EmailService,
    notices as unknown as NotificationsService,
    valkey as unknown as ValkeyClient,
    { now: () => now } as Clock,
    'https://shop.example.test',
  );
  return { service, subscription, users, email, notices };
}

describe('SubscriptionRemindersService', () => {
  it('emails the verified owner once per past-due step, including overlapping deliveries', async () => {
    const { service, users, email } = setup();
    await Promise.all([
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

  it('skips an unverified address and a notice for a paid billing period', async () => {
    const unverified = setup('past_due', false);
    await unverified.service.sendDunning('shop', 'subscription', occurrence, 1);
    expect(unverified.email.send).not.toHaveBeenCalled();

    const paid = setup();
    paid.subscription.currentPeriodEnd = new Date('2027-01-04T04:00:00Z');
    await paid.service.sendDunning('shop', 'subscription', occurrence, 1);
    expect(paid.email.send).not.toHaveBeenCalled();
  });

  it('reminds an owner before a paid period ends with the Dhaka due date and a billing link', async () => {
    const { service, email, notices } = setup('active');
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
      text: expect.stringContaining('https://shop.example.test/billing'),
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
    ['more than one day away', beforeDue, false, 100_00],
    ['cancelled at period end', beforeDue, true, 100_00],
    ['a free renewal', beforeDue, false, 0],
  ])('skips the upcoming reminder when %s', async (scenario, now, cancelled, price) => {
    const { service, subscription, notices, email } = setup('active', true, now);
    if (scenario === 'more than one day away') subscription.currentPeriodEnd = occurrence;
    subscription.isCancellationScheduled = cancelled;
    subscription.pricePoisha = price;
    await service.remindBeforeDue('shop');
    expect(notices.notifyOwner).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });
});
