import 'reflect-metadata';

import type { Queue } from 'bullmq';
import { describe, expect, it, vi } from 'vitest';

import type { StoresService } from '../stores/stores.service';
import { PREPARE_NOTIFICATION_DIGEST } from './jobs/prepare-notification-digest.job';
import { NotificationDigestSweepService } from './notification-digest-sweep.service';
import type { NotificationDigestService } from './notification-digest.service';

const firstOwner = '019c01ea-cf15-7d31-a7f5-d73d66007ad9';
const secondOwner = '019c01ea-cf15-7d31-a7f5-d73d66007ada';
const storeId = '019c01ea-cf15-7d31-a7f5-d73d66007ad8';

function fixture() {
  const stores = {
    maintenanceStoreIds: vi.fn<StoresService['maintenanceStoreIds']>().mockResolvedValue([storeId]),
  };
  const digests = { queuedTarget: vi.fn<NotificationDigestService['queuedTarget']>() };
  const queue = { addBulk: vi.fn<Queue['addBulk']>().mockResolvedValue([]) };
  const service = new NotificationDigestSweepService(stores, digests, queue);
  return { digests, queue, service };
}

describe('NotificationDigestSweepService', () => {
  it('schedules only identifiers and retains the job identity for overlapping sweeps', async () => {
    const { service, digests, queue } = fixture();
    const target = { ownerUserId: firstOwner, cadence: 'daily', day: '2026-12-03' } as const;
    digests.queuedTarget.mockResolvedValue(target);
    await service.enqueue();
    await service.enqueue();

    const job = {
      name: PREPARE_NOTIFICATION_DIGEST,
      data: { storeId, ...target },
      opts: expect.objectContaining({
        jobId: `${PREPARE_NOTIFICATION_DIGEST}-${storeId}-${firstOwner}-daily-2026-12-03`,
        removeOnComplete: { age: 691200 },
        removeOnFail: { age: 691200 },
      }),
    };
    expect(queue.addBulk.mock.calls).toEqual([[[job]], [[job]]]);
  });

  it('keeps one weekly identity across report days, but changes it for a new owner or week', async () => {
    const { service, digests, queue } = fixture();
    digests.queuedTarget
      .mockResolvedValueOnce({ ownerUserId: firstOwner, cadence: 'weekly', day: '2026-11-29' })
      .mockResolvedValueOnce({ ownerUserId: firstOwner, cadence: 'weekly', day: '2026-12-01' })
      .mockResolvedValueOnce({ ownerUserId: secondOwner, cadence: 'weekly', day: '2026-12-01' })
      .mockResolvedValueOnce({ ownerUserId: firstOwner, cadence: 'weekly', day: '2026-12-06' });

    for (let attempt = 0; attempt < 4; attempt++) await service.enqueue();

    const base = `${PREPARE_NOTIFICATION_DIGEST}-${storeId}`;
    expect(queue.addBulk.mock.calls.map(([jobs]) => jobs[0]?.opts?.jobId)).toEqual([
      `${base}-${firstOwner}-weekly-2026-11-30`,
      `${base}-${firstOwner}-weekly-2026-11-30`,
      `${base}-${secondOwner}-weekly-2026-11-30`,
      `${base}-${firstOwner}-weekly-2026-12-07`,
    ]);
  });

  it('enqueues nothing when the shop has no eligible owner', async () => {
    const { service, digests, queue } = fixture();
    digests.queuedTarget.mockResolvedValue(null);
    await service.enqueue();
    expect(queue.addBulk).not.toHaveBeenCalled();
  });
});
