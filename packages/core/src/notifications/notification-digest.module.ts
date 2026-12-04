import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Module, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { AnalyticsReportsModule } from '../analytics/analytics-reports.module';
import { AuditModule } from '../audit/audit.module';
import { MetaAuthorizationModule } from '../channels/meta-authorization.module';
import { DueBookModule } from '../due-book/due-book.module';
import { InboxModule } from '../messaging/inbox.module';
import { scheduleJob } from '../platform/queue/job-schedule';
import { QUEUES } from '../platform/queue/queues';
import { HOUR_MS } from '../platform/time';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { WhatsAppTemplateLookupModule } from '../whatsapp-templates/whatsapp-template-lookup.module';
import { PrepareNotificationDigestJob } from './jobs/prepare-notification-digest.job';
import {
  QUEUE_NOTIFICATION_DIGESTS,
  QueueNotificationDigestsJob,
} from './jobs/queue-notification-digests.job';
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
export class NotificationDigestModule implements OnApplicationBootstrap {
  constructor(@InjectQueue(QUEUES.bulk) private readonly bulk: Queue) {}

  async onApplicationBootstrap() {
    await scheduleJob(this.bulk, QUEUE_NOTIFICATION_DIGESTS, HOUR_MS);
  }
}
