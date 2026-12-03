import { Inject, Injectable, Logger } from '@nestjs/common';

import { messageAttachmentsSchema, sentMessageTemplateSchema } from '@dakly/contracts/chats';
import { productCarouselSchema } from '@dakly/contracts/product-card';
import { MetaRequestError, type OutboundCard } from '@dakly/providers/channel/channel-driver';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';

import { ChannelConnectionsService } from '../channels/channel-connections.service';
import { ContactIdentitiesService } from '../contacts/contact-identities.service';
import { Clock } from '../platform/clock';
import { hashToken } from '../platform/crypto/token-hash';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { FILE_STORAGE_DRIVER } from '../platform/file-storage/file-storage.provider';
import { OutboxService } from '../platform/outbox/outbox.service';
import { DAY_MS } from '../platform/time';
import { SendPolicyService } from '../sending/send-policy.service';
import { StoresService } from '../stores/stores.service';
import { LaterLeadDispatchService } from './later-lead-dispatch.service';
import { messagingError } from './messaging.errors';
import { OutboundMessagingRepository } from './outbound-messaging.repository';
import type { OutgoingChannelMessage } from './outgoing-channel-message';
import { WebsiteVisitorSignalsService } from './website-visitor-signals.service';

type ChannelMessage = {
  id: string;
  conversationId: string;
  contactId: string;
  channel: OutgoingChannelMessage['channel'];
};
type VisitorDelivery = { isWebsite: boolean; visitorId?: string };
type MetaChannel = Exclude<ChannelMessage['channel'], 'website'>;
type DispatchRow = Awaited<ReturnType<OutboundMessagingRepository['findForDispatch']>> & {
  channel: MetaChannel;
};
export type CampaignMessageContent = {
  imageUrl?: string;
  buttons?: { title: string; payload: string }[];
  card?: OutboundCard;
};
// A refused image does not stop the text, so a sent message can still report it.
export type CampaignSendResult =
  | { status: 'sent'; externalMessageId: string; imageRejected?: true }
  | { status: 'failed'; errorCode: string }
  | { status: 'unconfirmed' };

type PendingDispatch = Omit<ChannelMessage, 'channel'> & {
  channel: MetaChannel;
  body: string;
  externalId: string;
  humanAgent: boolean;
  template: unknown;
  credential: Awaited<ReturnType<ChannelConnectionsService['prepareMetaSend']>>;
};

type DispatchIntent = DispatchRow &
  Pick<OutgoingChannelMessage, 'identityId' | 'category'> & { body: string };

// Meta's Human Agent tag gives staff seven days to reply.
const HUMAN_AGENT_WINDOW_MS = 7 * DAY_MS;

function humanAgentDeadline(
  message: Pick<DispatchRow, 'authorType' | 'category' | 'lastInboundAt'> & { channel: string },
) {
  const { authorType, category, lastInboundAt, channel } = message;
  // WhatsApp has no Human Agent tag, so staff keep the 24-hour window only.
  return channel !== 'whatsapp' &&
    authorType === 'user' &&
    category === 'staff_reply' &&
    lastInboundAt
    ? new Date(lastInboundAt.getTime() + HUMAN_AGENT_WINDOW_MS)
    : null;
}

@Injectable()
export class ChannelDispatchService {
  private readonly logger = new Logger(ChannelDispatchService.name);

  constructor(
    @Inject(ContactIdentitiesService) private readonly identities: ContactIdentitiesService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(ChannelConnectionsService) private readonly connections: ChannelConnectionsService,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(OutboundMessagingRepository) private readonly outbound: OutboundMessagingRepository,
    @Inject(SendPolicyService) private readonly sendPolicy: SendPolicyService,
    @Inject(LaterLeadDispatchService) private readonly laterLeads: LaterLeadDispatchService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(FILE_STORAGE_DRIVER) private readonly storage: FileStorageDriver,
    @Inject(WebsiteVisitorSignalsService) private readonly visitors: WebsiteVisitorSignalsService,
  ) {}

  async messengerSendTarget(
    storeId: string,
    {
      operationKey,
      ...route
    }: {
      operationKey: string;
      conversationId: string;
      contactId: string;
      identityId: string;
    },
  ) {
    const idempotencyKey = `outbound:${hashToken(operationKey).toString('hex')}`;
    const connectionId = await this.outbound.messengerSendConnection(storeId, {
      ...route,
      idempotencyKey,
    });
    if (connectionId)
      return {
        channel: 'messenger' as const,
        contactId: route.contactId,
        connectionId,
        identityId: route.identityId,
      };
  }

  async sendQueuedMessage(storeId: string, messageId: string): Promise<void> {
    if (this.transaction.isOpen()) throw messagingError('MESSAGING_INSIDE_TRANSACTION');
    if (await this.deliverToVisitor(storeId, messageId)) return;
    const pending = await this.prepareChannelDispatch(storeId, messageId);
    if (!pending) return;
    if (await this.stores.isSuspended(storeId)) {
      await this.failed(storeId, pending, 'store_inactive');
      return;
    }
    await this.submit(storeId, pending, {
      imageUrl: this.imageUrl(pending),
      card: this.outboundCard(pending),
    });
  }

  // A website visitor has no vendor to send through: a saved reply is a delivered reply, and the
  // visitor's open widget is told to read it. Returns true when the message was a website one.
  private async deliverToVisitor(storeId: string, messageId: string): Promise<boolean> {
    const result = await this.transaction.runLocked(storeId, async (): Promise<VisitorDelivery> => {
      const row = await this.outbound.findForDispatch(storeId, messageId);
      if (row?.channel !== 'website') return { isWebsite: false };
      const { identityId, category, body, channel } = row;
      const message = { ...row, channel };
      const refuse = async (errorCode: string) => {
        await this.recordChannelOutcome(storeId, message, errorCode);
        return { isWebsite: true };
      };
      if (await this.stores.isSuspended(storeId)) return refuse('store_inactive');
      if (!identityId || !category || body === null) return refuse('send_intent_missing');
      const refusal = await this.visitorRefusal(storeId, category);
      if (refusal) return refuse(refusal);
      const identity = await this.identities.findOutboundIdentity(storeId, {
        ...message,
        identityId,
      });
      if (!identity) return refuse('no_address');
      if (!(await this.outbound.markAttempt(storeId, messageId))) return { isWebsite: true };
      const outcome = { externalMessageId: messageId, sentAt: this.clock.now() };
      await this.recordChannelOutcome(
        storeId,
        message,
        { ...outcome, preview: body.slice(0, 160) },
        'attempted',
      );
      return { isWebsite: true, visitorId: identity.externalId };
    });
    if (result.isWebsite && result.visitorId)
      await this.visitors.replyDelivered(storeId, result.visitorId, messageId);
    return result.isWebsite;
  }

  private async visitorRefusal(storeId: string, category: OutgoingChannelMessage['category']) {
    if (category === 'marketing') return 'send_category_unsupported';
    const { extensions } = await this.stores.settings(storeId);
    if (category === 'staff_reply' && !extensions.includes('chats')) return 'chats_disabled';
    return undefined;
  }

  // The Meta servers fetch the photo, so the link outlives the send but not by long.
  private imageUrl({ attachments }: { attachments: unknown }) {
    const parsed = messageAttachmentsSchema.safeParse(attachments);
    const image = parsed.success
      ? parsed.data.find((item) => item.kind === 'image' && item.status === 'stored')
      : undefined;
    return image?.status === 'stored'
      ? this.storage.createDownloadUrl(image.objectKey, 600)
      : undefined;
  }

  // Only the words Meta needs: the name, language and variables of the approved template.
  private template(stored: unknown) {
    const parsed = sentMessageTemplateSchema.safeParse(stored);
    return parsed.success
      ? {
          name: parsed.data.name,
          language: parsed.data.language,
          parameters: parsed.data.parameters,
          headerImageUrl: parsed.data.headerImageUrl,
        }
      : undefined;
  }

  // A card that no longer parses goes out as the plain text it was saved with.
  private outboundCard({ card }: { card: unknown }): OutboundCard | undefined {
    const parsed = productCarouselSchema.safeParse(card);
    if (!parsed.success) return undefined;
    return {
      elements: parsed.data.elements.map(({ imageObjectKey, ...element }) => ({
        ...element,
        ...(imageObjectKey
          ? { imageUrl: this.storage.createDownloadUrl(imageObjectKey, 600) }
          : {}),
      })),
    };
  }

  // A campaign recipient's message was checked by the campaign's own claim just before this, so
  // the gate does not run again; the rest of the transport is the same as for a chat reply.
  async sendCampaignMessage(
    storeId: string,
    messageId: string,
    content: CampaignMessageContent,
    retryOnSuspension: boolean,
  ): Promise<CampaignSendResult> {
    if (this.transaction.isOpen()) throw messagingError('MESSAGING_INSIDE_TRANSACTION');
    const pending = await this.prepareCampaignDispatch(storeId, messageId);
    // Nothing was prepared: the message was already attempted, so its outcome is not known here.
    if (!pending) return { status: 'unconfirmed' };
    if (!(await this.stores.isSuspended(storeId))) return this.submit(storeId, pending, content);
    if (!retryOnSuspension) return this.failed(storeId, pending, 'store_inactive');
    await this.outbound.releaseAttempt(storeId, pending.id);
    return { status: 'failed', errorCode: 'store_inactive' };
  }

  private async submit(
    storeId: string,
    pending: PendingDispatch,
    content: CampaignMessageContent,
  ): Promise<CampaignSendResult> {
    let sent;
    try {
      sent = await this.connections.sendMetaMessage(pending.credential, {
        externalConversationId: pending.externalId,
        text: pending.body,
        operationKey: pending.id,
        humanAgent: pending.humanAgent,
        template: this.template(pending.template),
        ...content,
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'DECRYPTION_FAILED')
        return this.failed(storeId, pending, 'connection_unavailable');
      if (!(error instanceof MetaRequestError)) throw error;
      if (error.code === 'auth_error' || error.code === 'rejected')
        return this.refused(storeId, pending, error);
      // Without acceptance or rejection, the stored attempt stays pending for reconciliation.
      return { status: 'unconfirmed' };
    }
    await this.recordChannelOutcome(
      storeId,
      pending,
      { ...sent, sentAt: this.clock.now(), preview: pending.body.slice(0, 160) || 'Photo' },
      'attempted',
    );
    return { status: 'sent', ...sent };
  }

  private refused(storeId: string, pending: PendingDispatch, error: MetaRequestError) {
    this.logger.warn({
      message: 'Meta refused a message',
      storeId,
      metaCode: error.graphError?.code,
      metaSubcode: error.graphError?.subcode,
    });
    return this.failed(storeId, pending, error.reason ?? error.code);
  }

  private async failed(storeId: string, pending: PendingDispatch, errorCode: string) {
    await this.recordChannelOutcome(storeId, pending, errorCode, 'attempted');
    return { status: 'failed', errorCode } as const;
  }

  private prepareCampaignDispatch(storeId: string, messageId: string) {
    return this.transaction.runLocked(storeId, async () => {
      const row = await this.outbound.findForDispatch(storeId, messageId);
      if (!row || row.channel === 'website') return;
      const { identityId, body, channel } = row;
      if (!identityId || body === null) return;
      const message = { ...row, channel };
      const identity = await this.identities.findOutboundIdentity(storeId, {
        ...message,
        identityId,
      });
      if (!identity) return this.recordChannelOutcome(storeId, message, 'no_address');
      let credential;
      try {
        credential = await this.connections.prepareMetaSend(storeId, row.connectionId, channel);
      } catch (error) {
        if (error instanceof AppError && error.code === 'CHANNEL_NOT_CONNECTED')
          return this.recordChannelOutcome(storeId, message, 'channel_not_connected');
        throw error;
      }
      if (!(await this.outbound.markAttempt(storeId, messageId))) return;
      return { ...message, body, externalId: identity.externalId, humanAgent: false, credential };
    });
  }

  private prepareChannelDispatch(storeId: string, messageId: string) {
    return this.transaction.runLocked(storeId, async () => {
      const row = await this.outbound.findForDispatch(storeId, messageId);
      if (!row || row.channel === 'website') return;
      const { identityId, category, body, channel } = row;
      const message = { ...row, channel };
      if (!(await this.stores.isActive(storeId)))
        return this.recordChannelOutcome(storeId, message, 'store_inactive');
      if (!identityId || !category || body === null)
        return this.recordChannelOutcome(storeId, message, 'send_intent_missing');
      if (category === 'marketing')
        return this.recordChannelOutcome(storeId, message, 'send_category_unsupported');
      const intent = { ...message, identityId, category, body };
      if (
        category === 'staff_reply' &&
        !(await this.stores.settings(storeId)).extensions.includes('chats')
      )
        return this.recordChannelOutcome(storeId, intent, 'chats_disabled');
      return this.claimChannelDispatch(storeId, intent);
    });
  }

  private async claimChannelDispatch(storeId: string, original: DispatchIntent) {
    const { message, gate, replacement } = await this.selectChannelDispatch(storeId, original);
    const { connectionId, channel } = message;
    if (!gate) return;
    if (gate.decision.action !== 'send')
      return this.recordChannelOutcome(
        storeId,
        message,
        gate.decision.action === 'skip' ? gate.decision.reason : 'quiet_hours',
      );
    const identity = await this.identities.findOutboundIdentity(storeId, message);
    if (!identity) return this.recordChannelOutcome(storeId, message, 'no_address');
    let credential;
    try {
      credential = await this.connections.prepareMetaSend(storeId, connectionId, channel);
    } catch (error) {
      if (
        error instanceof AppError &&
        ['CHANNEL_NOT_CONNECTED', 'META_CHANNEL_NOT_CONFIGURED'].includes(error.code)
      )
        return this.recordChannelOutcome(storeId, message, error.code.toLowerCase());
      throw error;
    }
    if (!(await this.laterLeads.maySend(storeId, message)))
      return this.recordChannelOutcome(storeId, message, 'later_lead_stopped');
    if (!(await this.outbound.markAttempt(storeId, message.id, replacement))) return;
    return {
      ...message,
      externalId: identity.externalId,
      humanAgent: gate.humanAgent,
      credential,
    };
  }

  private async selectChannelDispatch(storeId: string, original: DispatchIntent) {
    const gate = await this.checkChannelDispatch(storeId, original, original.category);
    if (gate?.decision.action !== 'skip' || gate.decision.reason !== 'window_closed')
      return { gate, message: original };
    const restarted = await this.laterLeads.restartAfterWindow(storeId, original, gate.at);
    if (!restarted) return { gate, message: original };
    const message = { ...original, ...restarted };
    return {
      gate: await this.checkChannelDispatch(storeId, message, message.category),
      message,
      replacement: { body: restarted.body, template: restarted.template },
    };
  }

  private async checkChannelDispatch(
    storeId: string,
    message: DispatchRow,
    category: OutgoingChannelMessage['category'],
  ) {
    const request = {
      channel: message.channel,
      category,
      contactId: message.contactId,
      sendsTemplate:
        message.channel === 'whatsapp' && this.template(message.template) !== undefined,
    };
    const deadline = humanAgentDeadline(message) ?? message.windowExpiresAt;
    const initial = await this.sendPolicy.checkForSend(storeId, {
      ...request,
      windowClosesAt: deadline,
    });
    // Inbound messages can advance the window while the gate waits for the contact lock.
    const current = await this.outbound.findForDispatch(storeId, message.id);
    if (!current) return;
    const humanDeadline = humanAgentDeadline(current);
    const windowClosesAt = humanDeadline ?? current.windowExpiresAt;
    const checked =
      deadline?.getTime() === windowClosesAt?.getTime()
        ? initial
        : await this.sendPolicy.checkForSend(storeId, { ...request, windowClosesAt });
    const humanAgent =
      humanDeadline !== null && (!current.windowExpiresAt || checked.at >= current.windowExpiresAt);
    return { decision: checked.decision, humanAgent, at: checked.at };
  }

  private async recordChannelOutcome(
    storeId: string,
    message: ChannelMessage,
    outcome: { externalMessageId: string; sentAt: Date; preview: string } | string,
    stage: 'unclaimed' | 'attempted' = 'unclaimed',
  ) {
    // Serialize confirmation with receipts that may arrive before Meta returns.
    await this.transaction.runLocked(storeId, async () => {
      const sent = typeof outcome !== 'string';
      const updated = await this.outbound.finish(
        storeId,
        message.id,
        sent
          ? {
              status: 'sent',
              externalId: outcome.externalMessageId,
              sentAt: outcome.sentAt,
              errorCode: null,
            }
          : { status: 'failed', errorCode: outcome },
        stage,
      );
      if (!updated) return;
      if (sent)
        await this.outbound.advanceConversation(storeId, message.conversationId, {
          at: outcome.sentAt,
          preview: outcome.preview,
        });
      await this.outbox.publish({
        type: sent ? 'message.sent' : 'message.failed',
        storeId,
        occurredAt: this.clock.now().toISOString(),
        payload: {
          messageId: message.id,
          conversationId: message.conversationId,
          contactId: message.contactId,
          channel: message.channel,
        },
      });
    });
  }
}
