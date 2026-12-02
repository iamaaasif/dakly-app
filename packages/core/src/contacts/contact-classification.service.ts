import { Inject, Injectable } from '@nestjs/common';

import type { notCustomerReasons } from '@dakly/contracts/contacts';

import { contactError } from './contacts.errors';
import { ContactsRepository } from './contacts.repository';

@Injectable()
export class ContactClassificationService {
  constructor(@Inject(ContactsRepository) private readonly contacts: ContactsRepository) {}

  async markNotCustomer(
    storeId: string,
    contactId: string,
    reason: (typeof notCustomerReasons)[number],
  ): Promise<boolean> {
    const changed = await this.contacts.markNotCustomer(storeId, contactId, reason);
    if (!changed && !(await this.contacts.findById(storeId, contactId)))
      throw contactError('CONTACT_NOT_FOUND');
    return changed;
  }
}
