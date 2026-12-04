import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { UsersModule } from '../auth/users.module';
import { ContactsModule } from '../contacts/contacts.module';
import { OrdersModule } from '../orders/orders.module';
import { ClockModule } from '../platform/clock.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { UploadSafetyModule } from '../platform/file-storage/upload-safety.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { ProductsModule } from '../products/products.module';
import { SendingModule } from '../sending/sending.module';
import { StoresModule } from '../stores/stores.module';
import { TeamModule } from '../team/team.module';
import { WhatsAppTemplatesModule } from '../whatsapp-templates/whatsapp-templates.module';
import { ConversationClassificationService } from './conversation-classification.service';
import { ConversationHandoverService } from './conversation-handover.service';
import { ConversationIntentRepository } from './conversation-intent.repository';
import { ConversationIntentService } from './conversation-intent.service';
import { ConversationOrdersService } from './conversation-orders.service';
import { ConversationReplyService } from './conversation-reply.service';
import { InboxShownProductsRepository } from './inbox-shown-products.repository';
import { InboxController } from './inbox.controller';
import { InboxRepository } from './inbox.repository';
import { InboxService } from './inbox.service';
import { LaterLeadsService } from './later-leads.service';
import { MessagingModule } from './messaging.module';
import { OrderInquiriesController } from './order-inquiries.controller';
import { OrderInquiriesRepository } from './order-inquiries.repository';
import { OrderInquiriesService } from './order-inquiries.service';
import { OrderTabCountsService } from './order-tab-counts.service';
import { StaffReplyRepository } from './staff-reply.repository';
import { SystemMessagesModule } from './system-messages.module';
import { WorkflowChatRepository } from './workflow-chat.repository';

@Module({
  imports: [
    AuditModule,
    ClockModule,
    ContactsModule,
    FileStorageModule,
    MessagingModule,
    OrdersModule,
    OutboxModule,
    ProductsModule,
    SendingModule,
    StoresModule,
    SystemMessagesModule,
    TeamModule,
    UsersModule,
    UploadSafetyModule,
    WhatsAppTemplatesModule,
  ],
  controllers: [InboxController, OrderInquiriesController],
  providers: [
    ConversationClassificationService,
    ConversationHandoverService,
    ConversationIntentRepository,
    ConversationIntentService,
    InboxRepository,
    InboxShownProductsRepository,
    InboxService,
    LaterLeadsService,
    ConversationReplyService,
    ConversationOrdersService,
    OrderInquiriesRepository,
    OrderInquiriesService,
    OrderTabCountsService,
    StaffReplyRepository,
    WorkflowChatRepository,
  ],
  exports: [
    ConversationIntentService,
    ConversationReplyService,
    InboxRepository,
    InboxService,
    LaterLeadsService,
  ],
})
export class InboxModule {}
