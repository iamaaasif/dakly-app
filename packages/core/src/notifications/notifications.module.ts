import { Module } from '@nestjs/common';

import { WebPushDriver } from '@dakly/providers/push/web-push/web-push-driver';

import { UsersModule } from '../auth/users.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { loadEnv } from '../platform/config/env';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TeamModule } from '../team/team.module';
import { NotificationDigestRecipientController } from './notification-digest-recipient.controller';
import { NotificationDigestRecipientService } from './notification-digest-recipient.service';
import { NotificationPreferencesController } from './notification-preferences.controller';
import { NotificationStreamService } from './notification-stream.service';
import { NotificationsController } from './notifications.controller';
import { NotificationsRepository } from './notifications.repository';
import { NotificationsService } from './notifications.service';
import { PushSubscriptionsController } from './push-subscriptions.controller';
import { PushSubscriptionsRepository } from './push-subscriptions.repository';
import {
  PUSH_CREDENTIALS,
  PUSH_DRIVER,
  PushSubscriptionsService,
} from './push-subscriptions.service';

@Module({
  imports: [CacheModule, ClockModule, OutboxModule, SessionsModule, TeamModule, UsersModule],
  controllers: [
    NotificationDigestRecipientController,
    NotificationPreferencesController,
    NotificationsController,
    PushSubscriptionsController,
  ],
  providers: [
    NotificationDigestRecipientService,
    NotificationsRepository,
    NotificationsService,
    NotificationStreamService,
    PushSubscriptionsRepository,
    PushSubscriptionsService,
    { provide: PUSH_DRIVER, useFactory: () => new WebPushDriver() },
    {
      provide: PUSH_CREDENTIALS,
      useFactory: () => {
        const env = loadEnv();
        return env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
          ? {
              publicKey: env.VAPID_PUBLIC_KEY,
              privateKey: env.VAPID_PRIVATE_KEY,
              subject: env.VAPID_SUBJECT,
            }
          : null;
      },
    },
  ],
  exports: [
    NotificationDigestRecipientService,
    NotificationsService,
    NotificationStreamService,
    PushSubscriptionsService,
  ],
})
export class NotificationsModule {}
