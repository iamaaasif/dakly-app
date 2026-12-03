import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { Clock } from '../platform/clock';
import { QUEUES } from '../platform/queue/queues';
import { DAY_MS, JOB_POLL_INTERVAL_MS } from '../platform/time';
import { BillingRepository } from './billing.repository';
import { REMIND_SUBSCRIPTION_BEFORE_DUE } from './jobs/remind-subscription-before-due.job';
import { RENEW_SUBSCRIPTION } from './jobs/renew-subscription.job';
import {
  SUBSCRIPTION_REMINDER_LEAD_MS,
  SUBSCRIPTION_REMINDER_RETRY_MS,
} from './subscription-reminders.service';

const PAGE_SIZE = 100;

@Injectable()
export class SubscriptionJobsService {
  constructor(
    @Inject(BillingRepository) private readonly repository: BillingRepository,
    @Inject(Clock) private readonly clock: Clock,
    @InjectQueue(QUEUES.payments) private readonly queue: Queue,
  ) {}

  async scheduleRenewals() {
    const now = this.clock.now();
    const day = Math.floor(now.getTime() / DAY_MS);
    const reminderHorizon = new Date(now.getTime() + SUBSCRIPTION_REMINDER_LEAD_MS);
    let after: string | null = null;
    for (;;) {
      const storeIds = await this.repository.dueRenewals(reminderHorizon, after, PAGE_SIZE);
      await this.queue.addBulk(
        storeIds.flatMap((storeId) => [
          subscriptionJob(RENEW_SUBSCRIPTION, storeId, day, JOB_POLL_INTERVAL_MS),
          subscriptionJob(
            REMIND_SUBSCRIPTION_BEFORE_DUE,
            storeId,
            day,
            SUBSCRIPTION_REMINDER_RETRY_MS,
          ),
        ]),
      );
      if (storeIds.length < PAGE_SIZE) return;
      after = storeIds.at(-1) ?? null;
    }
  }
}

function subscriptionJob(name: string, storeId: string, day: number, delay: number) {
  return {
    name,
    data: { storeId },
    opts: {
      jobId: `${name}-${storeId}-${day}`,
      attempts: 3,
      backoff: { type: 'exponential' as const, delay },
      removeOnComplete: true,
      removeOnFail: 100,
    },
  };
}
