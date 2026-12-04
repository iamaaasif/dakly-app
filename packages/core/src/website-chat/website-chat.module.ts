import { Module } from '@nestjs/common';

import { MessagingModule } from '../messaging/messaging.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { UploadSafetyModule } from '../platform/file-storage/upload-safety.module';
import { VisitorStreamModule } from '../visitor-stream/visitor-stream.module';
import { WebsiteChannelModule } from '../website-channel/website-channel.module';
import { VISITOR_SIGNING_KEY, VisitorTokens, loadVisitorSigningKey } from './visitor-tokens';
import { WEBSITE_BOT_CHECK_DRIVER, createWebsiteBotCheckDriver } from './website-chat-provider';
import { WebsiteChatController } from './website-chat.controller';
import { WebsiteChatService } from './website-chat.service';
import { WebsiteVisitorUploadsService } from './website-visitor-uploads.service';

@Module({
  imports: [
    CacheModule,
    ClockModule,
    FileStorageModule,
    UploadSafetyModule,
    MessagingModule,
    VisitorStreamModule,
    WebsiteChannelModule,
  ],
  controllers: [WebsiteChatController],
  providers: [
    { provide: WEBSITE_BOT_CHECK_DRIVER, useFactory: () => createWebsiteBotCheckDriver() },
    { provide: VISITOR_SIGNING_KEY, useFactory: () => loadVisitorSigningKey() },
    VisitorTokens,
    WebsiteChatService,
    WebsiteVisitorUploadsService,
  ],
  exports: [WebsiteChatService],
})
export class WebsiteChatModule {}
