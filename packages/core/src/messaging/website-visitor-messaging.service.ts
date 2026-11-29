import { Inject, Injectable } from '@nestjs/common';

import { ContactIdentitiesService } from '../contacts/contact-identities.service';
import { ChannelConnectionsService } from '../channels/channel-connections.service';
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
}
