import { Module } from '@nestjs/common';

import { BillingModule } from '../billing/billing.module';
import { MetaAuthorizationModule } from '../channels/meta-authorization.module';
import { ConsentsModule } from '../consents/consents.module';
import { ContactsModule } from '../contacts/contacts.module';
import { KillSwitchesModule } from '../kill-switches/kill-switches.module';
import { ClockModule } from '../platform/clock.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { SendingModule } from '../sending/sending.module';
import { SmsModule } from '../sms/sms.module';
import { SmsSendersModule } from '../sms-senders/sms-senders.module';
import { StoresModule } from '../stores/stores.module';
import { VisitorStreamModule } from '../visitor-stream/visitor-stream.module';
import { WhatsAppTemplatesModule } from '../whatsapp-templates/whatsapp-templates.module';
import { ChannelDispatchService } from './channel-dispatch.service';
import { ChannelReceiptsRepository } from './channel-receipts.repository';
import { ChannelReceiptsService } from './channel-receipts.service';
import { InboundMessagingRepository } from './inbound-messaging.repository';
import { InboundRemovalService } from './inbound-removal.service';
import { LaterLeadDispatchService } from './later-lead-dispatch.service';
import { LaterLeadsRepository } from './later-leads.repository';
import { MessagingService } from './messaging.service';
import { OutboundMessagingRepository } from './outbound-messaging.repository';
import { OwnerAppMessagesRepository } from './owner-app-messages.repository';
import { OwnerAppMessagesService } from './owner-app-messages.service';
import { QueuedMessageRecoveryService } from './queued-message-recovery.service';
import { WebsiteVisitorHistoryRepository } from './website-visitor-history.repository';
import { WebsiteVisitorHistoryService } from './website-visitor-history.service';
import { WebsiteVisitorMessagingService } from './website-visitor-messaging.service';
import { WebsiteVisitorSignalsService } from './website-visitor-signals.service';
import { WhatsAppChatService } from './whatsapp-chat.service';

@Module({
  imports: [
    BillingModule,
    ContactsModule,
    KillSwitchesModule,
    ConsentsModule,
    ClockModule,
    OutboxModule,
    FileStorageModule,
    SendingModule,
    StoresModule,
    MetaAuthorizationModule,
    SmsModule,
    SmsSendersModule,
    VisitorStreamModule,
    WhatsAppTemplatesModule,
  ],
  providers: [
    MessagingService,
    WhatsAppChatService,
    InboundRemovalService,
    ChannelDispatchService,
    LaterLeadDispatchService,
    LaterLeadsRepository,
    InboundMessagingRepository,
    OutboundMessagingRepository,
    ChannelReceiptsRepository,
    ChannelReceiptsService,
    OwnerAppMessagesRepository,
    OwnerAppMessagesService,
    QueuedMessageRecoveryService,
    WebsiteVisitorHistoryRepository,
    WebsiteVisitorHistoryService,
    WebsiteVisitorMessagingService,
    WebsiteVisitorSignalsService,
  ],
  exports: [
    LaterLeadsRepository,
    MessagingService,
    WhatsAppChatService,
    InboundRemovalService,
    WebsiteVisitorMessagingService,
    ChannelDispatchService,
    ChannelReceiptsService,
    OwnerAppMessagesService,
    QueuedMessageRecoveryService,
    WebsiteVisitorHistoryService,
    WebsiteVisitorSignalsService,
  ],
})
export class MessagingModule {}
