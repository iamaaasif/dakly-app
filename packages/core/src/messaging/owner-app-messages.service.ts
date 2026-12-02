import { Inject, Injectable } from '@nestjs/common';

import type { OwnerAppMessage } from '@dakly/providers/channel/channel-driver';

import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { ContactIdentitiesService } from '../contacts/contact-identities.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { OutboxService } from '../platform/outbox/outbox.service';
import { MINUTE_MS } from '../platform/time';
import { OutboundMessagingRepository } from './outbound-messaging.repository';
import { OwnerAppMessagesRepository } from './owner-app-messages.repository';

type OwnerMessageOutcome =
  'stored' | 'duplicate' | 'unknown_account' | 'stale_delivery' | 'unmatched_receipt';

const MEDIA_PLACEHOLDER = 'Sent from the WhatsApp Business app (photo, voice note or file).';

// With coexistence the owner can answer from the WhatsApp Business app. Dakly stores that reply
// in the chat as a staff message and tells the AI to step back, so it never answers over the owner.
@Injectable()
export class OwnerAppMessagesService {
  constructor(
    @Inject(ChannelConnectionsService) private readonly connections: ChannelConnectionsService,
    @Inject(ContactIdentitiesService) private readonly identities: ContactIdentitiesService,
    @Inject(OwnerAppMessagesRepository) private readonly repository: OwnerAppMessagesRepository,
    @Inject(OutboundMessagingRepository) private readonly outbound: OutboundMessagingRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  record(storeId: string, echo: OwnerAppMessage, receivedAt: Date): Promise<OwnerMessageOutcome> {
    return this.transaction.runLocked(storeId, async () => {
      const connection = await this.connections.findInbound(storeId, {
        kind: 'whatsapp',
        externalAccountId: echo.accountExternalId,
      });
      if (!connection) return 'unknown_account';
      // Older echoes are history from before the number was connected, not a live reply.
      const at = echo.sentAt.getTime();
      if (
        receivedAt < connection.connectedAt ||
        at <= connection.connectedAt.getTime() ||
        at > receivedAt.getTime() + MINUTE_MS
      )
        return 'stale_delivery';
      const identity = await this.identities.findActiveChannelIdentity(storeId, {
        connectionId: connection.id,
        channel: 'whatsapp',
        externalId: echo.recipientExternalId,
      });
      if (!identity) return 'unmatched_receipt';
      const { id: identityId, contactId } = identity;
      const conversation = await this.outbound.findConversation(storeId, {
        contactId,
        connectionId: connection.id,
        channel: 'whatsapp',
      });
      if (!conversation) return 'unmatched_receipt';
      const body = echo.text ?? MEDIA_PLACEHOLDER;
      const message = await this.repository.insert(storeId, {
        conversationId: conversation.id,
        identityId,
        externalId: echo.externalMessageId,
        body,
        sentAt: echo.sentAt,
      });
      if (!message) return 'duplicate';
      await this.outbound.advanceConversation(storeId, conversation.id, {
        at: echo.sentAt,
        preview: body.slice(0, 160),
      });
      const payload = {
        messageId: message.id,
        conversationId: conversation.id,
        contactId,
        channel: 'whatsapp',
      } as const;
      const occurredAt = this.clock.now().toISOString();
      await this.outbox.publishAll([
        { type: 'message.sent', storeId, occurredAt, payload },
        { type: 'message.owner_replied', storeId, occurredAt, payload },
      ]);
      return 'stored';
    });
  }
}
