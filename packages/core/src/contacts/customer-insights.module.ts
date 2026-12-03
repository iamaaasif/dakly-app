import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { CustomerPurchaseKpisModule } from '../orders/customer-purchase-kpis.module';
import { ClockModule } from '../platform/clock.module';
import { SegmentsModule } from '../segments/segments.module';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { CustomerInsightCampaignService } from './customer-insight-campaign.service';
import { CustomerInsightsController } from './customer-insights.controller';
import { CustomerInsightsRepository } from './customer-insights.repository';
import { CustomerInsightsService } from './customer-insights.service';

@Module({
  imports: [
    AiModule,
    ClockModule,
    CustomerPurchaseKpisModule,
    SegmentsModule,
    StoresModule,
    TeamModule,
  ],
  controllers: [CustomerInsightsController],
  providers: [CustomerInsightsRepository, CustomerInsightsService, CustomerInsightCampaignService],
  exports: [CustomerInsightsService],
})
export class CustomerInsightsModule {}
