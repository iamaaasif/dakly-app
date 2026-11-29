import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { z } from 'zod';

import { Clock } from '../platform/clock';
import { QUEUES } from '../platform/queue/queues';
import { DAY_MS, JOB_POLL_INTERVAL_MS } from '../platform/time';
import { StoresService } from '../stores/stores.service';

const STORE_PAGE_SIZE = 100;
export const BUILD_CUSTOMER_INSIGHTS = 'build-customer-insights';

export const buildCustomerInsightsPayload = z.strictObject({
  storeId: z.uuid(),
  day: z.iso.date(),
});

@Injectable()
export class CustomerInsightsSweepService {
  constructor(
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(Clock) private readonly clock: Clock,
    @InjectQueue(QUEUES.bulk) private readonly bulk: Queue,
  ) {}

  async schedule() {
    const day = this.clock.now().toISOString().slice(0, 10);
    let after: string | null = null;
    for (;;) {
      const storeIds = await this.stores.maintenanceStoreIds(after, STORE_PAGE_SIZE);
      await this.bulk.addBulk(
        storeIds.map((storeId) => ({
          name: BUILD_CUSTOMER_INSIGHTS,
          data: { storeId, day },
          opts: {
            jobId: `${BUILD_CUSTOMER_INSIGHTS}-${storeId}-${day}`,
            attempts: 3,
            backoff: { type: 'exponential', delay: JOB_POLL_INTERVAL_MS },
            removeOnComplete: { age: DAY_MS / 1000 },
            removeOnFail: 100,
          },
        })),
      );
      if (storeIds.length < STORE_PAGE_SIZE) return;
      after = storeIds.at(-1) ?? null;
    }
  }
}
