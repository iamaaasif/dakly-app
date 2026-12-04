import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AnalyticsReportsModule } from '../analytics/analytics-reports.module';
import { DueBookModule } from '../due-book/due-book.module';
import { InboxModule } from '../messaging/inbox.module';
import { QUEUES } from '../platform/queue/queues';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { PrepareNotificationDigestJob } from './jobs/prepare-notification-digest.job';
import { QueueNotificationDigestsJob } from './jobs/queue-notification-digests.job';
import { NotificationDigestSweepService } from './notification-digest-sweep.service';
import { NotificationDigestService } from './notification-digest.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: QUEUES.bulk }),
    AnalyticsReportsModule,
    DueBookModule,
    InboxModule,
    StoresModule,
    TeamModule,
  ],
  providers: [
    NotificationDigestService,
    NotificationDigestSweepService,
    PrepareNotificationDigestJob,
    QueueNotificationDigestsJob,
  ],
  exports: [NotificationDigestService],
})
export class NotificationDigestModule {}
