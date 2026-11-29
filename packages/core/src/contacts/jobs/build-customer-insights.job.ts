import { Inject } from '@nestjs/common';

import { HandlesJob, type JobHandler } from '../../platform/queue/job-handler';
import { QUEUES } from '../../platform/queue/queues';
import {
  BUILD_CUSTOMER_INSIGHTS,
  buildCustomerInsightsPayload,
} from '../customer-insights-sweep.service';
import { CustomerInsightsService } from '../customer-insights.service';

@HandlesJob({ queue: QUEUES.bulk, name: BUILD_CUSTOMER_INSIGHTS })
export class BuildCustomerInsightsJob implements JobHandler {
  constructor(
    @Inject(CustomerInsightsService) private readonly insights: CustomerInsightsService,
  ) {}

  async handle(data: unknown) {
    const { storeId } = buildCustomerInsightsPayload.parse(data);
    await this.insights.rebuild(storeId);
  }
}
