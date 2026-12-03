import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { StaffAlertsModule } from '../admin/staff-alerts.module';
import { UsersModule } from '../auth/users.module';
import { EmailModule } from '../email/email.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { loadEnv } from '../platform/config/env';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { QUEUES } from '../platform/queue/queues';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { BillingModule } from './billing.module';
import { ApplySubscriptionPayment } from './jobs/apply-subscription-payment.job';
import { EmailOnSubscriptionPastDue } from './jobs/email-on-subscription-past-due.job';
import { EmailOnSubscriptionReadOnly } from './jobs/email-on-subscription-read-only.job';
import { RemindSubscriptionBeforeDueJob } from './jobs/remind-subscription-before-due.job';
import { RenewSubscriptionJob } from './jobs/renew-subscription.job';
import { SweepSubscriptionRenewalsJob } from './jobs/sweep-subscription-renewals.job';
import { SubscriptionJobsService } from './subscription-jobs.service';
import {
  SUBSCRIPTION_REMINDER_ORIGIN,
  SubscriptionRemindersService,
} from './subscription-reminders.service';
import { SubscriptionRenewalService } from './subscription-renewal.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: QUEUES.payments }),
    BillingModule,
    CacheModule,
    ClockModule,
    EmailModule,
    InvoicesModule,
    NotificationsModule,
    OutboxModule,
    PaymentsModule,
    StaffAlertsModule,
    StoresModule,
    TeamModule,
    UsersModule,
  ],
  providers: [
    ApplySubscriptionPayment,
    EmailOnSubscriptionPastDue,
    EmailOnSubscriptionReadOnly,
    RemindSubscriptionBeforeDueJob,
    RenewSubscriptionJob,
    SubscriptionJobsService,
    SubscriptionRemindersService,
    { provide: SUBSCRIPTION_REMINDER_ORIGIN, useFactory: () => loadEnv().WEB_ORIGINS[0] },
    SubscriptionRenewalService,
    SweepSubscriptionRenewalsJob,
  ],
})
export class BillingJobsModule {}
