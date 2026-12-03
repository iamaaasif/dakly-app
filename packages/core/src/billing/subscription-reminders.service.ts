import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';

import { UsersService } from '../auth/users.service';
import { EmailService } from '../email/email.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ValkeyClient } from '../platform/cache/valkey-client';
import { Clock } from '../platform/clock';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import { TeamService } from '../team/team.service';
import { BillingRepository } from './billing.repository';
import { nextPeriodTerms } from './subscription-renewal';

export const SUBSCRIPTION_REMINDER_ORIGIN = Symbol('SUBSCRIPTION_REMINDER_ORIGIN');
export const SUBSCRIPTION_REMINDER_RETRY_MS = 2 * MINUTE_MS;

const DELIVERY_LEASE_MS = MINUTE_MS;
const DELIVERY_RETENTION_MS = 7 * DAY_MS;

// A job whose claim expired must leave a newer delivery's claim alone.
const FINISH_DELIVERY = `
  if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
  if ARGV[2] == '0' then return redis.call('DEL', KEYS[1]) end
  return redis.call('SET', KEYS[1], 'sent', 'PX', ARGV[2])
`;

const BILLING_PATH = '/billing';
const dueDateFormat = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'long',
  timeZone: 'Asia/Dhaka',
});

@Injectable()
export class SubscriptionRemindersService {
  constructor(
    @Inject(BillingRepository) private readonly repository: BillingRepository,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(EmailService) private readonly email: EmailService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(ValkeyClient) private readonly valkey: ValkeyClient,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(SUBSCRIPTION_REMINDER_ORIGIN) private readonly webOrigin: string,
  ) {}

  async sendDunning(
    storeId: string,
    subscriptionId: string,
    occurredAt: Date,
    step: number | 'read-only',
  ) {
    const subscription = await this.repository.currentSubscription(storeId);
    const readOnly = step === 'read-only';
    if (
      subscription?.id !== subscriptionId ||
      subscription.currentPeriodEnd > occurredAt ||
      subscription.status !== (readOnly ? 'read_only' : 'past_due')
    )
      return;

    await this.sendToOwner(
      storeId,
      reminderKey(subscription, step),
      readOnly ? 'Your Dakly shop is read-only' : 'Your Dakly plan payment is due',
      readOnly
        ? 'Pay with Nagad to resume sending, posting and automation.'
        : 'Pay with Nagad for your next billing period.',
    );
  }

  async remindBeforeDue(storeId: string) {
    const now = this.clock.now();
    const subscription = await this.repository.lockForRenewal(storeId);
    if (
      !subscription ||
      (subscription.status !== 'active' && subscription.status !== 'trialing') ||
      subscription.isCancellationScheduled ||
      subscription.currentPeriodEnd <= now ||
      subscription.currentPeriodEnd.getTime() - now.getTime() > DAY_MS ||
      nextPeriodTerms(subscription).amountPoisha === 0
    )
      return;

    const dedupeKey = reminderKey(subscription, 'upcoming');
    const title = 'Your Dakly plan payment is due soon';
    const dueDate = dueDateFormat.format(subscription.currentPeriodEnd);
    const body = `Your next billing period starts on ${dueDate}. Open Billing when your payment is due to pay with Nagad.`;
    await this.notifications.notifyOwner(storeId, {
      type: 'subscription.payment_upcoming',
      category: 'billing',
      dedupeKey,
      title,
      body,
      actionUrl: BILLING_PATH,
    });
    await this.sendToOwner(storeId, dedupeKey, title, body);
  }

  private async sendToOwner(storeId: string, dedupeKey: string, subject: string, body: string) {
    const owner = await this.team.enabledOwnerId(storeId);
    if (!owner) return;
    const profile = await this.users.profile(owner);
    if (!profile.isEmailVerified || !profile.email) return;

    const key = `billing-reminder-email:${storeId}:${dedupeKey}`;
    const token = randomUUID();
    const cache = this.valkey.connection;
    if (!(await cache.set(key, token, 'PX', DELIVERY_LEASE_MS, 'NX'))) return;
    try {
      await this.email.send({
        to: profile.email,
        subject,
        text: `${body}\n\nBilling: ${new URL(BILLING_PATH, this.webOrigin).href}`,
      });
    } catch (error) {
      await cache.eval(FINISH_DELIVERY, 1, key, token, 0);
      throw error;
    }
    await cache.eval(FINISH_DELIVERY, 1, key, token, DELIVERY_RETENTION_MS);
  }
}

function reminderKey(
  subscription: { id: string; currentPeriodEnd: Date },
  step: number | 'read-only' | 'upcoming',
) {
  return `subscription:${subscription.id}:${subscription.currentPeriodEnd.toISOString()}:${step}`;
}
