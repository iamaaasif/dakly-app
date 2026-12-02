import { Inject, Injectable } from '@nestjs/common';

import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { ContactIdentitiesService } from '../contacts/contact-identities.service';
import { StoreTransaction } from '../platform/database/store-transaction';
import { InboundMessagingRepository } from './inbound-messaging.repository';

type Removal = {
  externalAccountId: string;
  externalSenderId: string;
  externalMessageId: string;
  removedAt: Date;
};

@Injectable()
export class InboundRemovalService {
  constructor(
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(ChannelConnectionsService) private readonly connections: ChannelConnectionsService,
    @Inject(ContactIdentitiesService) private readonly identities: ContactIdentitiesService,
    @Inject(InboundMessagingRepository) private readonly inbound: InboundMessagingRepository,
  ) {}

  // Only Instagram reports an unsent message. A message we never stored is not an error, because
  // Meta can send the event for one that arrived before the account was connected.
  removeInstagramMessage(
    storeId: string,
    input: Removal,
  ): Promise<'stored' | 'unknown_account' | 'unknown_message'> {
    return this.transaction.run(storeId, async () => {
      const connection = await this.connections.findInbound(storeId, {
        kind: 'instagram',
        externalAccountId: input.externalAccountId,
      });
      if (!connection) return 'unknown_account';
      const identity = await this.identities.findActiveChannelIdentity(storeId, {
        channel: 'instagram',
        connectionId: connection.id,
        externalId: input.externalSenderId,
      });
      if (!identity) return 'unknown_message';
      const removed = await this.inbound.removeMessage(
        storeId,
        { senderIdentityId: identity.id, externalMessageId: input.externalMessageId },
        input.removedAt,
      );
      return removed ? 'stored' : 'unknown_message';
    });
  }
}
