import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { ClockModule } from '../platform/clock.module';
import { QUEUES } from '../platform/queue/queues';
import { StoresModule } from '../stores/stores.module';
import { CustomerInsightsSweepService } from './customer-insights-sweep.service';
import { CustomerInsightsModule } from './customer-insights.module';
import { BuildCustomerInsightsJob } from './jobs/build-customer-insights.job';
import { SweepCustomerInsightsJob } from './jobs/sweep-customer-insights.job';

@Module({
  imports: [
    CustomerInsightsModule,
    StoresModule,
    ClockModule,
    BullModule.registerQueue({ name: QUEUES.bulk }),
  ],
  providers: [CustomerInsightsSweepService, BuildCustomerInsightsJob, SweepCustomerInsightsJob],
})
export class CustomerInsightsRepairModule {}
