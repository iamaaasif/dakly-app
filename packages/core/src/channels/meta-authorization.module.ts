import { Module } from '@nestjs/common';

import { NotificationsModule } from '../notifications/notifications.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { CryptoModule } from '../platform/crypto/crypto.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { ChannelConnectionsController } from './channel-connections.controller';
import { ChannelConnectionsRepository } from './channel-connections.repository';
import { ChannelConnectionsService } from './channel-connections.service';
import { MetaAuthorizationController } from './meta-authorization.controller';
import { MetaAuthorizationService } from './meta-authorization.service';
import { META_CHANNEL_DRIVER, createMetaChannelDriver } from './meta-channel-driver';
import { MetaPageSubscriptionsRepository } from './meta-page-subscriptions.repository';
import { MetaPageSubscriptionsService } from './meta-page-subscriptions.service';
import { WhatsAppAccountService } from './whatsapp-account.service';
import { WhatsAppSignupService } from './whatsapp-signup.service';

@Module({
  imports: [
    CacheModule,
    ClockModule,
    CryptoModule,
    NotificationsModule,
    OutboxModule,
    StoresModule,
    TeamModule,
  ],
  controllers: [MetaAuthorizationController, ChannelConnectionsController],
  providers: [
    { provide: META_CHANNEL_DRIVER, useFactory: createMetaChannelDriver },
    MetaAuthorizationService,
    WhatsAppSignupService,
    WhatsAppAccountService,
    ChannelConnectionsService,
    ChannelConnectionsRepository,
    MetaPageSubscriptionsRepository,
    MetaPageSubscriptionsService,
  ],
  exports: [
    ChannelConnectionsRepository,
    ChannelConnectionsService,
    MetaPageSubscriptionsService,
    WhatsAppAccountService,
  ],
})
export class MetaAuthorizationModule {}
