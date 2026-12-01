import { Inject, Injectable } from '@nestjs/common';

import type {
  ChannelDriver,
  ChannelKind,
  ChannelReceipt,
  CommentDriver,
  InboundComment,
  InboundMessage,
  InboundPostback,
  InboundRemoval,
  OwnerAppMessage,
  WhatsAppTemplateEvent,
} from '@dakly/providers/channel/channel-driver';

import { CommentsService } from '../comments/comments.service';
import { ChannelReceiptsService } from '../messaging/channel-receipts.service';
import { InboundRemovalService } from '../messaging/inbound-removal.service';
import { MessagingService } from '../messaging/messaging.service';
import { OwnerAppMessagesService } from '../messaging/owner-app-messages.service';
import { Clock } from '../platform/clock';
import { loadEnv } from '../platform/config/env';
import { AppError } from '../platform/errors/app-error';
import { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import { META_WEBHOOK_ERRORS } from './meta-webhooks.errors';
import { MetaWebhooksRepository } from './meta-webhooks.repository';

export const META_WEBHOOK_DRIVER = Symbol('META_WEBHOOK_DRIVER');

const connectionKind = {
  messenger: 'facebook_page',
  instagram: 'instagram',
  whatsapp: 'whatsapp',
} as const satisfies Record<ChannelKind, string>;

function accountKey(kind: string, externalAccountId: string) {
  return `${kind}:${externalAccountId}`;
}

@Injectable()
export class MetaWebhookRoutingService {
  private readonly appId = loadEnv().META_APP_ID;

  constructor(
    @Inject(MetaWebhooksRepository) private readonly repository: MetaWebhooksRepository,
    @Inject(META_WEBHOOK_DRIVER)
    private readonly driver: Pick<
      ChannelDriver,
      'parseWebhook' | 'parseReceipts' | 'parsePostbacks' | 'parseRemovals' | 'parseOwnerMessages'
    > &
      Pick<CommentDriver, 'parseComments'> & {
        parseTemplateEvents(payload: unknown): WhatsAppTemplateEvent[];
      },
    @Inject(Clock) private readonly clock: Clock,
    @Inject(MessagingService) private readonly messaging: MessagingService,
    @Inject(InboundRemovalService) private readonly removals: InboundRemovalService,
    @Inject(ChannelReceiptsService) private readonly receipts: ChannelReceiptsService,
    @Inject(OwnerAppMessagesService) private readonly ownerMessages: OwnerAppMessagesService,
    @Inject(CommentsService) private readonly comments: CommentsService,
    @Inject(WhatsAppTemplatesService) private readonly templates: WhatsAppTemplatesService,
  ) {}

  async process(webhookEventId: string, finalAttempt: boolean) {
    try {
      await this.routeDelivery(webhookEventId, finalAttempt);
    } catch (error) {
      if (finalAttempt)
        await this.repository.finish(webhookEventId, {
          status: 'failed',
          error: 'processing_failed',
          processedAt: this.clock.now(),
        });
      throw error;
    }
  }

  private async routeDelivery(webhookEventId: string, finalAttempt: boolean) {
    const delivery = await this.repository.findReceived(webhookEventId);
    if (!delivery) return;
    const templateEvents = this.driver.parseTemplateEvents(delivery.payload);
    if (templateEvents.length) return this.routeTemplateEvents(webhookEventId, templateEvents);
    const messages = this.driver.parseWebhook(delivery.payload);
    const receipts = this.driver.parseReceipts(delivery.payload);
    const events = [
      ...messages,
      ...this.driver.parsePostbacks(delivery.payload),
      ...this.driver.parseRemovals(delivery.payload),
      ...this.driver.parseOwnerMessages(delivery.payload),
      ...this.driver.parseComments(delivery.payload),
      ...receipts.filter(
        (receipt) => receipt.kind === 'echo' && receipt.appExternalId === this.appId,
      ),
      ...receipts.filter((receipt) => receipt.kind !== 'echo'),
    ];
    const accounts = new Map(
      events.map(({ channel, accountExternalId }) => {
        const kind = connectionKind[channel];
        return [
          accountKey(kind, accountExternalId),
          { kind, externalAccountId: accountExternalId },
        ];
      }),
    );
    if (!accounts.size)
      return this.repository.finish(webhookEventId, {
        status: 'ignored',
        error: 'unsupported_delivery',
        processedAt: this.clock.now(),
        payload: null,
      });
    const stores = new Map(
      (await this.repository.findStoresForAccounts([...accounts.values()])).map(
        ({ kind, externalAccountId, storeId }) => [accountKey(kind, externalAccountId), storeId],
      ),
    );
    const outcomes = [];
    for (const event of events) {
      const storeId = stores.get(
        accountKey(connectionKind[event.channel], event.accountExternalId),
      );
      if (!storeId) continue;
      outcomes.push(await this.routeEvent(storeId, event, delivery.receivedAt, finalAttempt));
    }
    if (outcomes.includes('receipt_pending'))
      throw new AppError('META_RECEIPT_PENDING', META_WEBHOOK_ERRORS.META_RECEIPT_PENDING);
    const processed = outcomes.some((outcome) => ['stored', 'duplicate'].includes(outcome));
    const reason = outcomes.at(-1) ?? 'unknown_account';
    await this.repository.finish(webhookEventId, {
      status: processed ? 'processed' : 'ignored',
      error: processed ? null : reason,
      processedAt: this.clock.now(),
      payload: null,
    });
  }

  private async routeTemplateEvents(webhookEventId: string, events: WhatsAppTemplateEvent[]) {
    let applied = false;
    for (const event of events) {
      const storeId = await this.templates.storeForAccount(event.accountExternalId);
      if (storeId && (await this.templates.applyMetaEvent(storeId, event))) applied = true;
    }
    await this.repository.finish(webhookEventId, {
      status: applied ? 'processed' : 'ignored',
      error: applied ? null : 'unknown_template',
      processedAt: this.clock.now(),
      payload: null,
    });
  }

  private routeEvent(
    storeId: string,
    event:
      | InboundMessage
      | InboundPostback
      | InboundComment
      | InboundRemoval
      | OwnerAppMessage
      | ChannelReceipt,
    receivedAt: Date,
    finalAttempt: boolean,
  ) {
    if ('recipientExternalId' in event && !('kind' in event))
      return this.ownerMessages.record(storeId, event, receivedAt);
    if ('kind' in event) return this.receipts.record(storeId, event, receivedAt, finalAttempt);
    if ('externalCommentId' in event) return this.routeComment(storeId, event, receivedAt);
    if ('payload' in event) return this.routePostback(storeId, event, receivedAt);
    if ('occurredAt' in event) return this.routeRemoval(storeId, event);
    return this.routeMessage(storeId, event, receivedAt);
  }

  private routeComment(storeId: string, comment: InboundComment, receivedAt: Date) {
    return this.comments.receive(storeId, {
      kind: connectionKind[comment.channel],
      externalAccountId: comment.accountExternalId,
      externalPostId: comment.externalPostId,
      externalCommentId: comment.externalCommentId,
      parentExternalCommentId: comment.parentExternalCommentId,
      authorExternalId: comment.authorExternalId,
      authorName: comment.authorName,
      text: comment.text,
      commentedAt: comment.commentedAt,
      receivedAt,
    });
  }

  private routeRemoval(storeId: string, removal: InboundRemoval) {
    return this.removals.removeInstagramMessage(storeId, {
      externalAccountId: removal.accountExternalId,
      externalSenderId: removal.senderExternalId,
      externalMessageId: removal.externalMessageId,
      removedAt: removal.occurredAt,
    });
  }

  private routePostback(storeId: string, postback: InboundPostback, receivedAt: Date) {
    return this.messaging.receivePostback(storeId, {
      kind: connectionKind[postback.channel],
      externalAccountId: postback.accountExternalId,
      externalSenderId: postback.senderExternalId,
      payload: postback.payload,
      sentAt: postback.occurredAt,
      receivedAt,
    });
  }

  private routeMessage(storeId: string, message: InboundMessage, receivedAt: Date) {
    return this.messaging.receiveInboundMessage(storeId, {
      kind: connectionKind[message.channel],
      externalAccountId: message.accountExternalId,
      externalSenderId: message.senderExternalId,
      externalMessageId: message.externalMessageId,
      content: message.text,
      attachments: message.attachments.map(({ kind, url }) => ({ kind, sourceUrl: url })),
      referral: message.referral,
      sentAt: message.sentAt,
      receivedAt,
    });
  }
}
