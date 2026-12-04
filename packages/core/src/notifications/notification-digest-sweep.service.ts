import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { QUEUES } from '../platform/queue/queues';
import { DAY_MS, JOB_POLL_INTERVAL_MS } from '../platform/time';
import { StoresService } from '../stores/stores.service';
import { PREPARE_NOTIFICATION_DIGEST } from './jobs/prepare-notification-digest.job';
import { NotificationDigestService } from './notification-digest.service';

const STORE_PAGE_SIZE = 100;
const jobRetention = { age: (8 * DAY_MS) / 1000 };

@Injectable()
export class NotificationDigestSweepService {
  constructor(
    @Inject(StoresService) private readonly stores: Pick<StoresService, 'maintenanceStoreIds'>,
    @Inject(NotificationDigestService)
    private readonly digests: Pick<NotificationDigestService, 'queuedTarget'>,
    @InjectQueue(QUEUES.bulk) private readonly queue: Pick<Queue, 'addBulk'>,
  ) {}

  async enqueue() {
    let after: string | null = null;
    for (;;) {
      const storeIds = await this.stores.maintenanceStoreIds(after, STORE_PAGE_SIZE);
      const jobs: Parameters<Queue['addBulk']>[0] = [];
      for (const storeId of storeIds) {
        const target = await this.digests.queuedTarget(storeId);
        if (!target) continue;
        const { ownerUserId, cadence, day } = target;
        const period = cadence === 'daily' ? day : weekOfPreparation(day);
        jobs.push({
          name: PREPARE_NOTIFICATION_DIGEST,
          data: { storeId, ...target },
          opts: {
            jobId: `${PREPARE_NOTIFICATION_DIGEST}-${storeId}-${ownerUserId}-${cadence}-${period}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: JOB_POLL_INTERVAL_MS },
            removeOnComplete: jobRetention,
            removeOnFail: jobRetention,
          },
        });
      }
      if (jobs.length) await this.queue.addBulk(jobs);
      if (storeIds.length < STORE_PAGE_SIZE) return;
      after = storeIds.at(-1) ?? null;
    }
  }
}

// The report covers yesterday, but the weekly limit belongs to the shop's current calendar week.
function weekOfPreparation(reportDay: string) {
  const localDay = new Date(`${reportDay}T00:00:00Z`);
  localDay.setUTCDate(localDay.getUTCDate() + 1);
  const sinceMonday = (localDay.getUTCDay() + 6) % 7;
  localDay.setUTCDate(localDay.getUTCDate() - sinceMonday);
  return localDay.toISOString().slice(0, 10);
}
