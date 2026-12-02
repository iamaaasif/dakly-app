import { Inject, Injectable } from '@nestjs/common';

import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { ContactIdentitiesService } from '../contacts/contact-identities.service';
import { ContactMatchSuggestionsService } from '../contacts/contact-match-suggestions.service';
import { hashToken } from '../platform/crypto/token-hash';
import { StoreTransaction } from '../platform/database/store-transaction';
import { InboundMessagingRepository } from './inbound-messaging.repository';
import { MessagingService } from './messaging.service';

// A visitor's message on a shop's website. The caller proved the visitor and the connection from
// a signed token; the connection is checked again here, inside the transaction.
@Injectable()
export class WebsiteVisitorMessagingService {
  constructor(
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(ChannelConnectionsService) private readonly connections: ChannelConnectionsService,
    @Inject(InboundMessagingRepository) private readonly inbound: InboundMessagingRepository,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(ContactIdentitiesService) private readonly identities: ContactIdentitiesService,
    @Inject(ContactMatchSuggestionsService)
    private readonly matchSuggestions: ContactMatchSuggestionsService,
  ) {}

  receive(
    storeId: string,
    input: {
      channelConnectionId: string;
      visitorId: string;
      clientMessageId: string;
      text: string;
      photos: { objectKey: string; contentType: string; sizeBytes: number }[];
      pageUrl?: string;
    },
    now: Date,
  ) {
    const { channelConnectionId, visitorId, clientMessageId, text, photos, pageUrl } = input;
    return this.transaction.run(storeId, async () => {
      await this.connections.requireActive(storeId, channelConnectionId);
      const identity = JSON.stringify([channelConnectionId, clientMessageId]);
      const idempotencyKey = `inbound:${hashToken(identity).toString('hex')}`;
      if (!(await this.inbound.claimMessageKey(storeId, idempotencyKey))) return 'duplicate';
      const outcome = await this.messaging.storeInbound(
        storeId,
        {
          kind: 'website',
          externalAccountId: channelConnectionId,
          externalSenderId: visitorId,
          externalMessageId: clientMessageId,
          content: text || null,
          attachments: [],
          storedImages: photos,
          sentAt: now,
          receivedAt: now,
        },
        { id: channelConnectionId, channel: 'website', idempotencyKey },
      );
      if (pageUrl)
        await this.identities.recordVisitorPage(
          storeId,
          { connectionId: channelConnectionId, externalId: visitorId, channel: 'website' },
          pageUrl,
        );
      return outcome;
    });
  }

  // The visitor's own number goes to the profile through the same rule as a buyer's phone in a
  // chat: an empty profile takes it, and a number another profile holds becomes a possible match
  // for staff. The answer never says which.
  async savePhone(
    storeId: string,
    input: { channelConnectionId: string; visitorId: string; phone: string },
  ): Promise<void> {
    const identity = await this.identities.findActiveChannelIdentity(storeId, {
      connectionId: input.channelConnectionId,
      externalId: input.visitorId,
      channel: 'website',
    });
    // No message yet means no profile; the widget asks only after a reply, so this is a stray call.
    if (!identity) return;
    await this.matchSuggestions.captureOwnPhone(storeId, {
      contactId: identity.contactId,
      phone: input.phone,
    });
  }

  // Details the shop's page passed for this visitor. Each fills an empty profile field only; the
  // phone follows the same rule as the visitor's own number. No profile yet means no message yet,
  // and the widget sends them again after the first one.
  async saveDetails(
    storeId: string,
    input: {
      channelConnectionId: string;
      visitorId: string;
      name?: string;
      email?: string;
      phone?: string;
    },
  ): Promise<void> {
    const identity = await this.identities.findActiveChannelIdentity(storeId, {
      connectionId: input.channelConnectionId,
      externalId: input.visitorId,
      channel: 'website',
    });
    if (!identity) return;
    const { contactId } = identity;
    if (input.name) await this.identities.recordOwnName(storeId, contactId, input.name);
    if (input.email)
      await this.identities.recordOwnEmail(storeId, contactId, input.email.toLowerCase());
    if (input.phone)
      await this.matchSuggestions.captureOwnPhone(storeId, { contactId, phone: input.phone });
  }
}
