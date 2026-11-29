import { Module } from '@nestjs/common';

import { ClockModule } from '../platform/clock.module';
import { StoresModule } from '../stores/stores.module';
import { CustomerInsightsController } from './customer-insights.controller';
import { CustomerInsightsRepository } from './customer-insights.repository';
import { CustomerInsightsService } from './customer-insights.service';

@Module({
  imports: [ClockModule, StoresModule],
  controllers: [CustomerInsightsController],
  providers: [CustomerInsightsRepository, CustomerInsightsService],
  exports: [CustomerInsightsService],
})
export class CustomerInsightsModule {}
