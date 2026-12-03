import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import type { MarkNotCustomerInput } from '@dakly/contracts/chats';

import { AuditService } from '../audit/audit.service';
import { ContactClassificationService } from '../contacts/contact-classification.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { InboxService } from './inbox.service';
import { SystemMessagesService } from './system-messages.service';

@Injectable()
export class ConversationClassificationService {
  constructor(
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(ContactClassificationService) private readonly contacts: ContactClassificationService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(SystemMessagesService) private readonly systemMessages: SystemMessagesService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  markNotCustomer(
    storeId: string,
    id: string,
    actor: Extract<AuditEntry['actor'], { kind: 'user' }>,
    { reason }: MarkNotCustomerInput,
  ) {
    return this.transaction.run(storeId, async () => {
      const { contactId } = await this.inbox.get(storeId, id);
      if (await this.contacts.markNotCustomer(storeId, contactId, reason)) {
        await this.systemMessages.append(storeId, {
          conversationId: id,
          contactId,
          body: 'Contact marked as not a customer',
          createdAt: this.clock.now(),
        });
        await this.audit.record(storeId, {
          actor,
          action: 'contact.marked_not_customer',
          entityType: 'contact',
          entityId: contactId,
          after: { state: 'not_customer' },
        });
      }
      return this.inbox.get(storeId, id);
    });
  }
}
