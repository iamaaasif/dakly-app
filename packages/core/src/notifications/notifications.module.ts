import { Module } from '@nestjs/common';

import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TeamModule } from '../team/team.module';
import { EventStreamController } from './event-stream.controller';
import { NotificationPreferencesController } from './notification-preferences.controller';
import { NotificationStreamService } from './notification-stream.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsRepository } from './notifications.repository';
import { NotificationsService } from './notifications.service';
import { PushSubscriptionsController } from './push-subscriptions.controller';
import { PushSubscriptionsRepository } from './push-subscriptions.repository';
import { PushSubscriptionsService } from './push-subscriptions.service';

@Module({
  imports: [CacheModule, ClockModule, OutboxModule, SessionsModule, TeamModule],
  controllers: [
    NotificationPreferencesController,
    NotificationsController,
    EventStreamController,
    PushSubscriptionsController,
  ],
  providers: [
    NotificationsRepository,
    NotificationsService,
    NotificationStreamService,
    PushSubscriptionsRepository,
    PushSubscriptionsService,
  ],
  exports: [NotificationsService, NotificationStreamService, PushSubscriptionsService],
})
export class NotificationsModule {}
