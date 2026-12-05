import { Module } from '@nestjs/common';

import { FakePhotoToolsDriver } from '@dakly/providers/image/fake-photo-tools-driver';

import { AuditModule } from '../audit/audit.module';
import { BillingModule } from '../billing/billing.module';
import { MetaAuthorizationModule } from '../channels/meta-authorization.module';
import { OrdersModule } from '../orders/orders.module';
import { ClockModule } from '../platform/clock.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { UploadSafetyModule } from '../platform/file-storage/upload-safety.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { ProductsModule } from '../products/products.module';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { PhotoToolsController } from './photo-tools.controller';
import { PHOTO_TOOLS_DRIVER, PhotoToolsService } from './photo-tools.service';
import { PlatformInterestController } from './platform-interest.controller';
import { PlatformInterestRepository } from './platform-interest.repository';
import { PlatformInterestService } from './platform-interest.service';
import { PostMediaController } from './post-media.controller';
import { PostMediaService } from './post-media.service';
import { PostingSlotsController } from './posting-slots.controller';
import { PostingSlotsService } from './posting-slots.service';
import { PublishedPostsRepository } from './published-posts.repository';
import { PublishedPostsService } from './published-posts.service';
import { SocialAnalyticsRepository } from './social-analytics.repository';
import { SocialAnalyticsService } from './social-analytics.service';
import { SocialRescheduleRepository } from './social-reschedule.repository';
import { SocialRescheduleService } from './social-reschedule.service';
import { SocialController } from './social.controller';
import { SocialRepository } from './social.repository';
import { SocialService } from './social.service';

@Module({
  imports: [
    BillingModule,
    AuditModule,
    ClockModule,
    FileStorageModule,
    MetaAuthorizationModule,
    OrdersModule,
    OutboxModule,
    ProductsModule,
    StoresModule,
    TeamModule,
    UploadSafetyModule,
  ],
  controllers: [
    PlatformInterestController,
    PhotoToolsController,
    PostingSlotsController,
    PostMediaController,
    SocialController,
  ],
  providers: [
    {
      provide: PHOTO_TOOLS_DRIVER,
      useFactory: () =>
        process.env.POST_PHOTO_TOOLS_PREVIEW === 'true' ? new FakePhotoToolsDriver() : null,
    },
    PhotoToolsService,
    PlatformInterestRepository,
    PlatformInterestService,
    PostingSlotsService,
    PostMediaService,
    PublishedPostsRepository,
    PublishedPostsService,
    SocialAnalyticsRepository,
    SocialAnalyticsService,
    SocialRescheduleService,
    SocialService,
    SocialRescheduleRepository,
    SocialRepository,
  ],
  exports: [PostMediaService, PublishedPostsService, SocialAnalyticsService, SocialService],
})
export class SocialModule {}
