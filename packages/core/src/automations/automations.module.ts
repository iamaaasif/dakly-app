import { Module } from '@nestjs/common';

import { AnalyticsReportsModule } from '../analytics/analytics-reports.module';
import { BillingModule } from '../billing/billing.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ClockModule } from '../platform/clock.module';
import { SegmentsModule } from '../segments/segments.module';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { WalletsModule } from '../wallets/wallets.module';
import { WhatsAppTemplateLookupModule } from '../whatsapp-templates/whatsapp-template-lookup.module';
import { AutomationAnalyticsRepository } from './automation-analytics.repository';
import { AutomationPreviewRepository } from './automation-preview.repository';
import { AutomationPreviewService } from './automation-preview.service';
import { AutomationReviewRepository } from './automation-review.repository';
import { AutomationReviewService } from './automation-review.service';
import { AutomationStepStatsRepository } from './automation-step-stats.repository';
import { AutomationsController } from './automations.controller';
import { AutomationsRepository } from './automations.repository';
import { AutomationsService } from './automations.service';

@Module({
  imports: [
    BillingModule,
    AnalyticsReportsModule,
    ClockModule,
    NotificationsModule,
    SegmentsModule,
    StoresModule,
    TeamModule,
    WalletsModule,
    WhatsAppTemplateLookupModule,
  ],
  controllers: [AutomationsController],
  providers: [
    AutomationAnalyticsRepository,
    AutomationReviewRepository,
    AutomationReviewService,
    AutomationStepStatsRepository,
    AutomationsRepository,
    AutomationsService,
    AutomationPreviewRepository,
    AutomationPreviewService,
  ],
  exports: [AutomationsService],
})
export class AutomationsModule {}
