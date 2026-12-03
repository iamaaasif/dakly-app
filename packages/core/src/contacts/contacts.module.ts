import { Module } from '@nestjs/common';

import { AuditModule } from '../audit/audit.module';
import { UsersModule } from '../auth/users.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { TeamModule } from '../team/team.module';
import { ContactClassificationService } from './contact-classification.service';
import { ContactDeletionService } from './contact-deletion.service';
import { ContactErasureModule } from './contact-erasure.module';
import { ContactExportRepository } from './contact-export.repository';
import { ContactExportService } from './contact-export.service';
import { ContactFollowUpQueueModule } from './contact-follow-up-queue.module';
import { ContactFollowUpsController } from './contact-follow-ups.controller';
import { ContactFollowUpsRepository } from './contact-follow-ups.repository';
import { ContactFollowUpsService } from './contact-follow-ups.service';
import { ContactIdentitiesRepository } from './contact-identities.repository';
import { ContactIdentitiesService } from './contact-identities.service';
import { ContactListRepository } from './contact-list.repository';
import { ContactListService } from './contact-list.service';
import { ContactMatchSuggestionsController } from './contact-match-suggestions.controller';
import { ContactMatchSuggestionsService } from './contact-match-suggestions.service';
import { ContactPhoneAccessService } from './contact-phone-access.service';
import { ContactRecipientsRepository } from './contact-recipients.repository';
import { ContactSearchRepository } from './contact-search.repository';
import { ContactTagsRepository } from './contact-tags.repository';
import { ContactTagsService } from './contact-tags.service';
import { ContactsController } from './contacts.controller';
import { ContactsRepository } from './contacts.repository';
import { ContactsService } from './contacts.service';
import { ImportContactsRepository } from './import-contacts.repository';
import { KhataCustomersService } from './khata-customers.service';
import { OrderContactsRepository } from './order-contacts.repository';
import { VoiceContactModule } from './voice-contact.module';

@Module({
  imports: [
    AuditModule,
    CacheModule,
    ClockModule,
    OutboxModule,
    TeamModule,
    ContactErasureModule,
    UsersModule,
    VoiceContactModule,
    ContactFollowUpQueueModule,
  ],
  controllers: [ContactsController, ContactMatchSuggestionsController, ContactFollowUpsController],
  providers: [
    ContactClassificationService,
    ContactListRepository,
    ContactListService,
    ContactSearchRepository,
    ContactTagsRepository,
    ContactTagsService,
    ContactsService,
    ContactDeletionService,
    KhataCustomersService,
    ContactExportService,
    ContactExportRepository,
    ContactFollowUpsRepository,
    ContactFollowUpsService,
    ContactsRepository,
    ContactRecipientsRepository,
    ContactIdentitiesRepository,
    ContactIdentitiesService,
    ContactMatchSuggestionsService,
    ContactPhoneAccessService,
    ImportContactsRepository,
    OrderContactsRepository,
  ],
  exports: [
    ContactClassificationService,
    ContactFollowUpsService,
    ContactsService,
    ContactListService,
    ContactTagsService,
    KhataCustomersService,
    ContactIdentitiesService,
    ContactMatchSuggestionsService,
  ],
})
export class ContactsModule {}
