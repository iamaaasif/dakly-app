import { Inject, Injectable } from '@nestjs/common';

import { ContactIdentitiesService } from '../contacts/contact-identities.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { InboundMessagingRepository } from './inbound-messaging.repository';

@Injectable()
export class WhatsAppChatService {
  constructor(
    @Inject(ContactIdentitiesService) private readonly identities: ContactIdentitiesService,
    @Inject(InboundMessagingRepository) private readonly inbound: InboundMessagingRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // A WhatsApp template can open a chat with a contact who never wrote in, so the identity and
  // the chat are made before the message is stored. Nothing comes back when the number belongs
  // to another contact, so the message is not sent to the wrong person.
  open(storeId: string, input: { connectionId: string; contactId: string; externalId: string }) {
    return this.transaction.run(storeId, async () => {
      const identity = await this.identities.ensureWhatsAppIdentity(storeId, input);
      if (!identity) return undefined;
      await this.inbound.getConversation(
        storeId,
        {
          channel: 'whatsapp',
          channelConnectionId: input.connectionId,
          contactId: input.contactId,
        },
        this.clock.now(),
      );
      return { identityId: identity.id, address: identity.externalId };
    });
  }
}
