import 'reflect-metadata';

import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';

import { PREPARE_NOTIFICATION_DIGEST } from './jobs/prepare-notification-digest.job';
import { NotificationDigestSweepService } from './notification-digest-sweep.service';
import type { NotificationDigestService } from './notification-digest.service';

const firstOwner = '019c01ea-cf15-7d31-a7f5-d73d66007ad9';
const secondOwner = '019c01ea-cf15-7d31-a7f5-d73d66007ada';
const storeId = '019c01ea-cf15-7d31-a7f5-d73d66007ad8';

function fixture() {
  const digests = { queuedTarget: vi.fn<NotificationDigestService['queuedTarget']>() };
  const queue = { add: vi.fn<Queue['add']>() };
  const recipients = { hasCurrentConsent: vi.fn(async () => true) };
  const service = new NotificationDigestSweepService(digests, queue, recipients);
  return { digests, queue, recipients, service };
}

describe('NotificationDigestSweepService', () => {
  it('schedules only identifiers and retains the job identity for overlapping sweeps', async () => {
    const { service, digests, queue } = fixture();
    const target = { ownerUserId: firstOwner, cadence: 'daily', day: '2026-12-03' } as const;
    digests.queuedTarget.mockResolvedValue(target);
    await service.enqueue(storeId);
    await service.enqueue(storeId);

    const job = {
      name: PREPARE_NOTIFICATION_DIGEST,
      data: { storeId, ...target },
      opts: expect.objectContaining({
        jobId: `${PREPARE_NOTIFICATION_DIGEST}-${storeId}-${firstOwner}-daily-2026-12-03`,
        removeOnComplete: { age: 691200 },
        removeOnFail: { age: 691200 },
      }),
    };
    expect(queue.add.mock.calls).toEqual([
      [job.name, job.data, job.opts],
      [job.name, job.data, job.opts],
    ]);
  });

  it('keeps one weekly identity across report days, but changes it for a new owner or week', async () => {
    const { service, digests, queue } = fixture();
    digests.queuedTarget
      .mockResolvedValueOnce({ ownerUserId: firstOwner, cadence: 'weekly', day: '2026-11-29' })
      .mockResolvedValueOnce({ ownerUserId: firstOwner, cadence: 'weekly', day: '2026-12-01' })
      .mockResolvedValueOnce({ ownerUserId: secondOwner, cadence: 'weekly', day: '2026-12-01' })
      .mockResolvedValueOnce({ ownerUserId: firstOwner, cadence: 'weekly', day: '2026-12-06' });

    for (let attempt = 0; attempt < 4; attempt++) await service.enqueue(storeId);

    const base = `${PREPARE_NOTIFICATION_DIGEST}-${storeId}`;
    expect(queue.add.mock.calls.map(([, , options]) => options?.jobId)).toEqual([
      `${base}-${firstOwner}-weekly-2026-11-30`,
      `${base}-${firstOwner}-weekly-2026-11-30`,
      `${base}-${secondOwner}-weekly-2026-11-30`,
      `${base}-${firstOwner}-weekly-2026-12-07`,
    ]);
  });

  it('enqueues nothing when the shop has no eligible owner', async () => {
    const { service, digests, queue } = fixture();
    digests.queuedTarget.mockResolvedValue(null);
    await service.enqueue(storeId);
    expect(queue.add).not.toHaveBeenCalled();
  });

  it('leaves the weekly slot available until the owner has opted in', async () => {
    const { service, digests, queue, recipients } = fixture();
    digests.queuedTarget.mockResolvedValue({
      ownerUserId: firstOwner,
      cadence: 'weekly',
      day: '2026-12-01',
    });
    recipients.hasCurrentConsent.mockResolvedValueOnce(false);
    await service.enqueue(storeId);
    expect(queue.add).not.toHaveBeenCalled();

    await service.enqueue(storeId);
    expect(queue.add).toHaveBeenCalledOnce();
  });
});
