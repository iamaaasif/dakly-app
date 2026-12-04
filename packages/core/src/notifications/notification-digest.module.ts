import { Module } from '@nestjs/common';

import { AnalyticsReportsModule } from '../analytics/analytics-reports.module';
import { DueBookModule } from '../due-book/due-book.module';
import { InboxModule } from '../messaging/inbox.module';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { NotificationDigestService } from './notification-digest.service';

@Module({
  imports: [AnalyticsReportsModule, DueBookModule, InboxModule, StoresModule, TeamModule],
  providers: [NotificationDigestService],
  exports: [NotificationDigestService],
})
export class NotificationDigestModule {}
