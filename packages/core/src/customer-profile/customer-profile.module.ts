import { Module } from '@nestjs/common';

import { ConsentsModule } from '../consents/consents.module';
import { ContactsModule } from '../contacts/contacts.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { ContactAddressMergeService } from './contact-address-merge.service';
import { ContactAddressesController } from './contact-addresses.controller';
import { ContactAddressesRepository } from './contact-addresses.repository';
import { ContactAddressesService } from './contact-addresses.service';
import { ContactNotesRepository } from './contact-notes.repository';
import { CustomerProfileController } from './customer-profile.controller';
import { CustomerProfileRepository } from './customer-profile.repository';
import { CustomerProfileService } from './customer-profile.service';

@Module({
  imports: [ConsentsModule, ContactsModule, FileStorageModule],
  controllers: [CustomerProfileController, ContactAddressesController],
  providers: [
    CustomerProfileRepository,
    ContactNotesRepository,
    CustomerProfileService,
    ContactAddressesRepository,
    ContactAddressesService,
    ContactAddressMergeService,
  ],
  exports: [ContactAddressMergeService],
})
export class CustomerProfileModule {}
