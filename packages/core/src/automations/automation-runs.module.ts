import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { CommentsModule } from '../comments/comments.module';
import { ContactsModule } from '../contacts/contacts.module';
import { LinksModule } from '../links/links.module';
import { InboxModule } from '../messaging/inbox.module';
import { MessagingModule } from '../messaging/messaging.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { OrdersModule } from '../orders/orders.module';
import { ClockModule } from '../platform/clock.module';
import { ErrorReportingModule } from '../platform/logging/error-reporting.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { QUEUES } from '../platform/queue/queues';
import { ProductsModule } from '../products/products.module';
import { SegmentsModule } from '../segments/segments.module';
import { SendingModule } from '../sending/sending.module';
import { StoresModule } from '../stores/stores.module';
import { WalletsModule } from '../wallets/wallets.module';
import { WhatsAppTemplateLookupModule } from '../whatsapp-templates/whatsapp-template-lookup.module';
import { AutomationActionsService } from './automation-actions.service';
import { AutomationBirthdaySweepService } from './automation-birthday-sweep.service';
import { AutomationBirthdaysService } from './automation-birthdays.service';
import { AutomationConditionsService } from './automation-conditions.service';
import { AutomationConfirmationTapService } from './automation-confirmation-tap.service';
import { AutomationEntryRepository } from './automation-entry.repository';
import { AutomationEntryService } from './automation-entry.service';
import { AutomationEventWaitsRepository } from './automation-event-waits.repository';
import { AutomationEventWakeService } from './automation-event-wake.service';
import { AutomationMessengerSendService } from './automation-messenger-send.service';
import { AutomationOrderTextService } from './automation-order-text.service';
import { AutomationPriorityRepository } from './automation-priority.repository';
import { AutomationPriorityService } from './automation-priority.service';
import { AutomationProductRecommendation } from './automation-product-recommendation';
import { AutomationRunsRepository } from './automation-runs.repository';
import { AutomationRunsService } from './automation-runs.service';
import { AutomationSendRetryService } from './automation-send-retry.service';
import { AutomationSmsDeliveryService } from './automation-sms-delivery.service';
import { AutomationsModule } from './automations.module';
import { AnswerAutomationConfirmationTap } from './jobs/answer-automation-confirmation-tap.job';
import { WakeAutomationOnReply } from './jobs/wake-automation-on-reply.job';
import { WakeAutomationOnTap } from './jobs/wake-automation-on-tap.job';

// Only the worker runs workflows; the API's AutomationsModule edits and publishes them.
@Module({
  imports: [
    AuditModule,
    AutomationsModule,
    BullModule.registerQueue({ name: QUEUES.bulk }),
    ClockModule,
    CommentsModule,
    ContactsModule,
    ErrorReportingModule,
    OutboxModule,
    InboxModule,
    LinksModule,
    MessagingModule,
    NotificationsModule,
    OrdersModule,
    ProductsModule,
    SegmentsModule,
    SendingModule,
    StoresModule,
    WalletsModule,
    WhatsAppTemplateLookupModule,
  ],
  providers: [
    AutomationActionsService,
    AutomationConditionsService,
    AutomationConfirmationTapService,
    AnswerAutomationConfirmationTap,
    AutomationOrderTextService,
    AutomationPriorityRepository,
    AutomationPriorityService,
    AutomationEventWaitsRepository,
    AutomationEventWakeService,
    WakeAutomationOnReply,
    WakeAutomationOnTap,
    AutomationRunsRepository,
    AutomationRunsService,
    AutomationEntryRepository,
    AutomationEntryService,
    AutomationSendRetryService,
    AutomationMessengerSendService,
    AutomationProductRecommendation,
    AutomationSmsDeliveryService,
    AutomationBirthdaysService,
    AutomationBirthdaySweepService,
  ],
  exports: [
    AutomationRunsService,
    AutomationEntryService,
    AutomationBirthdaysService,
    AutomationBirthdaySweepService,
  ],
})
export class AutomationRunsModule {}
