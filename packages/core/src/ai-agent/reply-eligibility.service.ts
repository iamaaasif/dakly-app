import { Inject, Injectable } from '@nestjs/common';

import type { chatChannels } from '@dakly/contracts/channels';

import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { ConsentService } from '../consents/consent.service';
import { ContactsService } from '../contacts/contacts.service';

// Whether the AI may answer a chat at all, before it reads a word of it.
@Injectable()
export class ReplyEligibilityService {
  constructor(
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(ConsentService) private readonly consent: ConsentService,
    @Inject(ChannelConnectionsService) private readonly channels: ChannelConnectionsService,
  ) {}

  async mayContact(
    storeId: string,
    contactId: string,
    channel: Exclude<(typeof chatChannels)[number], 'whatsapp'>,
  ) {
    const contact = await this.contacts.findRecipient(storeId, contactId);
    if (!contact || contact.kind === 'not_customer' || contact.isBlocked) return false;
    // A visitor who writes first on the shop's own site has no consent record to withdraw.
    if (channel === 'website') return true;
    const consent = await this.consent.current(storeId, [contactId], channel);
    return !consent.some(({ status }) => status === 'withdrawn');
  }

  // A channel in practice answers only the shop's testers, never other customers.
  async isAnswerable(
    storeId: string,
    turn: { contactId: string; connectionId: string },
    testers: string[],
  ) {
    return (
      testers.includes(turn.contactId) || (await this.channels.isAiLive(storeId, turn.connectionId))
    );
  }
}
