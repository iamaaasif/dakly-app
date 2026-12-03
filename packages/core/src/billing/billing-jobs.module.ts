import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { StaffAlertsModule } from '../admin/staff-alerts.module';
import { InvoicesModule } from '../invoices/invoices.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PaymentsModule } from '../payments/payments.module';
import { ClockModule } from '../platform/clock.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { QUEUES } from '../platform/queue/queues';
import { BillingModule } from './billing.module';
import { ApplySubscriptionPayment } from './jobs/apply-subscription-payment.job';
import { RenewSubscriptionJob } from './jobs/renew-subscription.job';
import { SweepSubscriptionRenewalsJob } from './jobs/sweep-subscription-renewals.job';
import { SubscriptionJobsService } from './subscription-jobs.service';
import { SubscriptionRenewalService } from './subscription-renewal.service';

@Module({
  imports: [
    BullModule.registerQueue({ name: QUEUES.payments }),
    BillingModule,
    ClockModule,
    InvoicesModule,
    NotificationsModule,
    OutboxModule,
    PaymentsModule,
    StaffAlertsModule,
  ],
  providers: [
    ApplySubscriptionPayment,
    RenewSubscriptionJob,
    SubscriptionJobsService,
    SubscriptionRenewalService,
    SweepSubscriptionRenewalsJob,
  ],
})
export class BillingJobsModule {}
