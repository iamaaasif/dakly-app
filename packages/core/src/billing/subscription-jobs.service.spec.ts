import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';

import type { Clock } from '../platform/clock';
import { DAY_MS } from '../platform/time';
import type { BillingRepository } from './billing.repository';
import { SubscriptionJobsService } from './subscription-jobs.service';

const now = new Date('2026-12-03T04:00:00Z');

describe('SubscriptionJobsService', () => {
  it('sweeps through the next three days and queues independent store jobs with stable ids', async () => {
    const repository = { dueRenewals: vi.fn(async () => ['shop']) };
    const queue = { addBulk: vi.fn(async () => []) };
    const service = new SubscriptionJobsService(
      repository as unknown as BillingRepository,
      { now: () => now } as Clock,
      queue as unknown as Queue,
    );
    await service.scheduleRenewals();
    expect(repository.dueRenewals).toHaveBeenCalledExactlyOnceWith(
      new Date(now.getTime() + 3 * DAY_MS),
      null,
      100,
    );
    expect(queue.addBulk).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({
        name: 'renew-subscription',
        data: { storeId: 'shop' },
        opts: expect.objectContaining({
          jobId: `renew-subscription-shop-${Math.floor(now.getTime() / DAY_MS)}`,
        }),
      }),
      expect.objectContaining({
        name: 'remind-subscription-before-due',
        data: { storeId: 'shop' },
        opts: expect.objectContaining({
          jobId: `remind-subscription-before-due-shop-${Math.floor(now.getTime() / DAY_MS)}`,
        }),
      }),
    ]);
  });
});
