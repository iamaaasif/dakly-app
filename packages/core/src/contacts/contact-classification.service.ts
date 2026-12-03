import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import type { notCustomerReasons } from '@dakly/contracts/contacts';

import { AuditService } from '../audit/audit.service';
import { StoreTransaction } from '../platform/database/store-transaction';
import { contactError } from './contacts.errors';
import { ContactsRepository } from './contacts.repository';

@Injectable()
export class ContactClassificationService {
  constructor(
    @Inject(ContactsRepository) private readonly contacts: ContactsRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  setBlocked(
    storeId: string,
    { contactId, isBlocked }: { contactId: string; isBlocked: boolean },
    actor: AuditEntry['actor'],
  ): Promise<void> {
    return this.transaction.run(storeId, async () => {
      if (!(await this.contacts.setBlocked(storeId, contactId, isBlocked))) {
        if (!(await this.contacts.findById(storeId, contactId)))
          throw contactError('CONTACT_NOT_FOUND');
        return;
      }
      await this.audit.record(storeId, {
        actor,
        action: isBlocked ? 'contacts.blocked' : 'contacts.unblocked',
        entityType: 'contact',
        entityId: contactId,
        before: { state: isBlocked ? 'unblocked' : 'blocked' },
        after: { state: isBlocked ? 'blocked' : 'unblocked' },
      });
    });
  }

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
