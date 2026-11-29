import { BullModule, InjectQueue } from '@nestjs/bullmq';
import { Module, type DynamicModule, type OnApplicationBootstrap } from '@nestjs/common';
import type { Queue } from 'bullmq';

import { FakeMetaPublishingDriver } from '@dakly/providers/social/meta/fake-meta-publishing-driver';
import { MetaGraphPublishingDriver } from '@dakly/providers/social/meta/meta-graph-publishing-driver';

import { AuditModule } from '../audit/audit.module';
import { BillingModule } from '../billing/billing.module';
import { MetaAuthorizationModule } from '../channels/meta-authorization.module';
import { KillSwitchesModule } from '../kill-switches/kill-switches.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ClockModule } from '../platform/clock.module';
import type { Env } from '../platform/config/env';
import { CryptoModule } from '../platform/crypto/crypto.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { scheduleJob } from '../platform/queue/job-schedule';
import { QUEUES } from '../platform/queue/queues';
import { DAY_MS, HOUR_MS, MINUTE_MS } from '../platform/time';
import { StoresModule } from '../stores/stores.module';
import { CheckPostTargetJob } from './jobs/check-post-target.job';
import { PublishPostTargetJob } from './jobs/publish-post-target.job';
import {
  QUEUE_FOLLOWER_REFRESHES,
  QueueFollowerRefreshesJob,
} from './jobs/queue-follower-refreshes.job';
import {
  QUEUE_POST_METRICS_REFRESHES,
  QueuePostMetricsRefreshesJob,
} from './jobs/queue-post-metrics-refreshes.job';
import { QueuePostOnScheduledJob } from './jobs/queue-post-on-scheduled.job';
import { RECOVER_POST_TARGETS, RecoverPostTargetsJob } from './jobs/recover-post-targets.job';
import { RefreshFollowerCountsJob } from './jobs/refresh-follower-counts.job';
import { RefreshPostMetricsJob } from './jobs/refresh-post-metrics.job';
import { SocialFollowersQueueService } from './social-followers-queue.service';
import { SocialFollowersService } from './social-followers.service';
import { SocialInsightsQueueService } from './social-insights-queue.service';
import { SocialInsightsRepository } from './social-insights.repository';
import { SocialInsightsService } from './social-insights.service';
import { SocialPublishRecoveryRepository } from './social-publish-recovery.repository';
import { SocialPublishingQueueService } from './social-publishing-queue.service';
import { META_PUBLISHING_DRIVER, SocialPublishingService } from './social-publishing.service';
import { SocialRepository } from './social.repository';

@Module({
  imports: [
    BillingModule,
    KillSwitchesModule,
    AuditModule,
    ClockModule,
    CryptoModule,
    FileStorageModule,
    MetaAuthorizationModule,
    NotificationsModule,
    OutboxModule,
    StoresModule,
    BullModule.registerQueue({ name: QUEUES.outbound }, { name: QUEUES.sync }),
  ],
  providers: [
    SocialRepository,
    SocialPublishRecoveryRepository,
    SocialPublishingService,
    SocialPublishingQueueService,
    SocialInsightsRepository,
    SocialInsightsService,
    SocialInsightsQueueService,
    CheckPostTargetJob,
    PublishPostTargetJob,
    QueuePostOnScheduledJob,
    RecoverPostTargetsJob,
    QueuePostMetricsRefreshesJob,
    RefreshPostMetricsJob,
    SocialFollowersService,
    SocialFollowersQueueService,
    QueueFollowerRefreshesJob,
    RefreshFollowerCountsJob,
  ],
})
export class SocialPublishingModule implements OnApplicationBootstrap {
  constructor(@InjectQueue(QUEUES.sync) private readonly sync: Queue) {}

  static forDriver(driver: NonNullable<Env['metaChannel']>['driver']): DynamicModule {
    return {
      module: SocialPublishingModule,
      providers: [
        {
          provide: META_PUBLISHING_DRIVER,
          useValue:
            driver === 'fake' ? new FakeMetaPublishingDriver() : new MetaGraphPublishingDriver(),
        },
      ],
    };
  }

  async onApplicationBootstrap() {
    await scheduleJob(this.sync, RECOVER_POST_TARGETS, MINUTE_MS);
    await scheduleJob(this.sync, QUEUE_POST_METRICS_REFRESHES, HOUR_MS);
    await scheduleJob(this.sync, QUEUE_FOLLOWER_REFRESHES, DAY_MS);
  }
}
