import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { CustomerPurchaseKpisModule } from '../orders/customer-purchase-kpis.module';
import { ClockModule } from '../platform/clock.module';
import { StoresModule } from '../stores/stores.module';
import { CustomerInsightsController } from './customer-insights.controller';
import { CustomerInsightsRepository } from './customer-insights.repository';
import { CustomerInsightsService } from './customer-insights.service';

@Module({
  imports: [AiModule, ClockModule, CustomerPurchaseKpisModule, StoresModule],
  controllers: [CustomerInsightsController],
  providers: [CustomerInsightsRepository, CustomerInsightsService],
  exports: [CustomerInsightsService],
})
export class CustomerInsightsModule {}
