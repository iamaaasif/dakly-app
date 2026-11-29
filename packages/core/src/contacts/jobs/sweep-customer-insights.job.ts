import { Inject } from '@nestjs/common';
import { z } from 'zod';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import { CustomerInsightsSweepService } from '../customer-insights-sweep.service';

export const SWEEP_CUSTOMER_INSIGHTS = 'sweep-customer-insights';

// The nightly sweep has no store. It queues one rebuild for each store.
const payload = z.strictObject({});

@HandlesJob({ queue: QUEUES.bulk, name: SWEEP_CUSTOMER_INSIGHTS })
export class SweepCustomerInsightsJob implements JobHandler {
  constructor(
    @Inject(CustomerInsightsSweepService) private readonly sweep: CustomerInsightsSweepService,
  ) {}

  async handle(data: unknown) {
    payload.parse(data);
    await this.sweep.schedule();
  }
}
