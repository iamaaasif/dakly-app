import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AnalyticsReportsModule } from '../analytics/analytics-reports.module';
import { AuditModule } from '../audit/audit.module';
import { MetaAuthorizationModule } from '../channels/meta-authorization.module';
import { DueBookModule } from '../due-book/due-book.module';
import { InboxModule } from '../messaging/inbox.module';
import { QUEUES } from '../platform/queue/queues';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { WhatsAppTemplateLookupModule } from '../whatsapp-templates/whatsapp-template-lookup.module';
import { PrepareNotificationDigestJob } from './jobs/prepare-notification-digest.job';
import { QueueNotificationDigestsJob } from './jobs/queue-notification-digests.job';
import { NotificationDigestDeliveryService } from './notification-digest-delivery.service';
import { NotificationDigestSweepService } from './notification-digest-sweep.service';
import { NotificationDigestService } from './notification-digest.service';
import { NotificationsModule } from './notifications.module';

@Module({
  imports: [
    BullModule.registerQueue({ name: QUEUES.bulk }),
    AnalyticsReportsModule,
    AuditModule,
    DueBookModule,
    InboxModule,
    MetaAuthorizationModule,
    NotificationsModule,
    StoresModule,
    TeamModule,
    WhatsAppTemplateLookupModule,
  ],
  providers: [
    NotificationDigestService,
    NotificationDigestDeliveryService,
    NotificationDigestSweepService,
    PrepareNotificationDigestJob,
    QueueNotificationDigestsJob,
  ],
  exports: [NotificationDigestService],
})
export class NotificationDigestModule {}
