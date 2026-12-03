import { Inject, Injectable, Logger } from '@nestjs/common';

import type { ChannelConnection, ChannelConnectionListQuery } from '@dakly/contracts/channels';
import { postingSlotsSchema, type PostingSlot } from '@dakly/contracts/social';
import type { StoreAccess } from '@dakly/contracts/team';
import {
  MetaRequestError,
  type ChannelDriver,
  type CommentDriver,
  type OutboundMessage,
  type ProfileDriver,
} from '@dakly/providers/channel/channel-driver';

import { NotificationsService } from '../notifications/notifications.service';
import { Clock } from '../platform/clock';
import { EnvelopeEncryption } from '../platform/crypto/envelope-encryption';
import { hasDatabaseTransactionScope } from '../platform/database/scoped-transactions';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { measureVendorCall } from '../platform/logging/vendor-call-metric';
import { OutboxService } from '../platform/outbox/outbox.service';
import { StoresService } from '../stores/stores.service';
import { TeamService } from '../team/team.service';
import { CHANNEL_CONNECTION_ERRORS } from './channel-connections.errors';
import { ChannelConnectionsRepository } from './channel-connections.repository';
import { META_CHANNEL_DRIVER } from './meta-channel-driver';
import { MetaPageSubscriptionsService } from './meta-page-subscriptions.service';

function connectionError(code: keyof typeof CHANNEL_CONNECTION_ERRORS) {
  return new AppError(code, CHANNEL_CONNECTION_ERRORS[code]);
}

type PreparedMetaSend = {
  storeId: string;
  connectionId: string;
  channel: OutboundMessage['channel'];
  ciphertext: Buffer;
  keyVersion: number;
  externalAccountId: string;
};

const sendConnectionKind = {
  messenger: 'facebook_page',
  instagram: 'instagram',
  whatsapp: 'whatsapp',
} as const satisfies Record<OutboundMessage['channel'], string>;

// Buttons are Messenger only; Instagram gets the text, the image and a product card.
type MetaMessage = Omit<Extract<OutboundMessage, { channel: 'messenger' }>, 'channel'> &
  Pick<Extract<OutboundMessage, { channel: 'whatsapp' }>, 'template'>;

function toOutbound(channel: OutboundMessage['channel'], message: MetaMessage): OutboundMessage {
  if (channel === 'messenger') return { ...message, channel };
  if (channel === 'whatsapp') {
    const { externalConversationId, text, operationKey, template } = message;
    return { channel, externalConversationId, text, operationKey, template };
  }
  const { externalConversationId, text, operationKey, humanAgent, imageUrl, card } = message;
  return { channel, externalConversationId, text, operationKey, humanAgent, imageUrl, card };
}

@Injectable()
export class ChannelConnectionsService {
  private readonly logger = new Logger(ChannelConnectionsService.name);

  constructor(
    @Inject(ChannelConnectionsRepository) private readonly repository: ChannelConnectionsRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(EnvelopeEncryption) private readonly encryption: EnvelopeEncryption,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(MetaPageSubscriptionsService)
    private readonly pageSubscriptions: MetaPageSubscriptionsService,
    @Inject(META_CHANNEL_DRIVER)
    private readonly driver:
      | (Pick<ChannelDriver, 'send' | 'downloadMedia' | 'showTyping'> &
          ProfileDriver &
          Omit<CommentDriver, 'parseComments'>)
      | null,
  ) {}

  async list(
    storeId: string,
    query: ChannelConnectionListQuery,
  ): Promise<{ items: ChannelConnection[]; nextCursor: string | null }> {
    const rows = await this.repository.list(storeId, query);
    const page = rows.slice(0, query.limit);
    return {
      nextCursor: rows.length > query.limit ? (page.at(-1)?.id ?? null) : null,
      items: page.map(
        ({ displayPhoneNumber, whatsappQualityRating, whatsappMessagingTier, ...row }) => ({
          ...row,
          whatsapp:
            row.kind === 'whatsapp'
              ? {
                  displayPhoneNumber,
                  qualityRating: whatsappQualityRating,
                  messagingTier: whatsappMessagingTier,
                }
              : null,
          tokenExpiresAt: row.tokenExpiresAt?.toISOString() ?? null,
          connectedAt: row.connectedAt.toISOString(),
          disconnectedAt: row.disconnectedAt?.toISOString() ?? null,
        }),
      ),
    };
  }

  hasActive(storeId: string): Promise<boolean> {
    return this.repository.hasActive(storeId);
  }

  async isAiLive(storeId: string, id: string) {
    return (await this.repository.aiState(storeId, id))?.isAiLive ?? false;
  }

  async requireActive(storeId: string, id: string): Promise<void> {
    const state = await this.repository.aiState(storeId, id);
    if (!state || state.status === 'disconnected')
      throw connectionError('CHANNEL_CONNECTION_NOT_FOUND');
    if (state.status !== 'active') throw connectionError('CHANNEL_NOT_CONNECTED');
  }

  // A Messenger campaign goes out from one connected Facebook Page.
  async requireFacebookPage(storeId: string, id: string): Promise<void> {
    await this.requireActive(storeId, id);
    if ((await this.repository.kindOf(storeId, id)) !== 'facebook_page')
      throw connectionError('CHANNEL_CONNECTION_NOT_FOUND');
  }

  // The connection a campaign goes out from: a Facebook Page for Messenger, the shop's one
  // connected number for WhatsApp, none for SMS. A copy of a WhatsApp campaign uses the number
  // connected now.
  async requireForCampaign(
    storeId: string,
    channel: 'sms' | 'messenger' | 'whatsapp',
    connectionId: string | null,
  ): Promise<string | null> {
    if (channel === 'whatsapp') {
      const account = await this.repository.activeWhatsAppAccount(storeId);
      if (!account) throw connectionError('CHANNEL_NOT_CONNECTED');
      return account.id;
    }
    if (channel === 'messenger' && connectionId)
      await this.requireFacebookPage(storeId, connectionId);
    return channel === 'messenger' ? connectionId : null;
  }

  // The caller checks the store's tests first; this only moves the channel out of practice.
  async goLive(storeId: string, id: string): Promise<void> {
    await this.requireActive(storeId, id);
    await this.repository.setAiLive(storeId, id, this.clock.now());
  }

  async postingConnections(storeId: string, ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.repository.findPostingConnections(storeId, ids);
    return rows.map(({ postingSlots, ...connection }) => ({
      ...connection,
      postingSlots: postingSlotsSchema.safeParse(postingSlots).data ?? null,
    }));
  }

  async savePostingSlots(
    storeId: string,
    input: { channelConnectionId: string; slots: PostingSlot[] },
  ) {
    const [saved] = await this.repository.savePostingSlots(storeId, {
      ...input,
      now: this.clock.now(),
    });
    if (!saved) return undefined;
    return { ...saved, postingSlots: input.slots };
  }

  async findInbound(
    storeId: string,
    lookup: Parameters<ChannelConnectionsRepository['findInbound']>[1],
  ) {
    const connection = await this.repository.findInbound(storeId, lookup);
    // Website visitors enter through their own service, not the Meta webhook path.
    if (!connection || connection.kind === 'website') return null;
    const channel = connection.kind === 'facebook_page' ? 'messenger' : connection.kind;
    return { id: connection.id, channel, connectedAt: connection.connectedAt } as const;
  }

  async storesWithPostingConnections(after: string | null) {
    const rows = await this.repository.storesWithPostingConnections(after);
    return rows.map((row) => row.storeId);
  }

  async activePostingConnectionIds(storeId: string) {
    const rows = await this.repository.activePostingConnectionIds(storeId);
    return rows.map((row) => row.id);
  }

  recordFollowerCount(storeId: string, id: string, followerCount: number, now: Date) {
    return this.repository.saveFollowerCount(storeId, id, followerCount, now);
  }

  async postingCredential(storeId: string, channelConnectionId: string) {
    const token = await this.repository.activeMetaToken(storeId, channelConnectionId);
    if (!token?.ciphertext || token.keyVersion === null) return undefined;
    const { kind, ciphertext, keyVersion, expiresAt, externalAccountId } = token;
    if (kind !== 'facebook_page' && kind !== 'instagram') return undefined;
    return { kind, ciphertext, keyVersion, expiresAt, externalAccountId };
  }

  async prepareMetaSend(
    storeId: string,
    connectionId: string,
    channel: OutboundMessage['channel'],
  ): Promise<PreparedMetaSend> {
    if (!this.driver) throw connectionError('META_CHANNEL_NOT_CONFIGURED');
    const credential = await this.repository.activeMetaToken(storeId, connectionId);
    const kind = sendConnectionKind[channel];
    if (!credential?.ciphertext || credential.keyVersion === null || credential.kind !== kind)
      throw connectionError('CHANNEL_NOT_CONNECTED');
    const { ciphertext, externalAccountId, keyVersion } = credential;
    return { storeId, connectionId, channel, ciphertext, externalAccountId, keyVersion };
  }

  async sendMetaMessage(prepared: PreparedMetaSend, message: MetaMessage) {
    if (hasDatabaseTransactionScope()) throw connectionError('CHANNEL_SEND_INSIDE_TRANSACTION');
    if (!this.driver) throw connectionError('META_CHANNEL_NOT_CONFIGURED');
    const { storeId, connectionId, channel, ciphertext, externalAccountId, keyVersion } = prepared;
    const token = this.encryption.decrypt(
      { owner: 'store', storeId, purpose: 'channel-access-token' },
      { ciphertext, keyVersion },
    );
    const driver = this.driver;
    try {
      return await measureVendorCall(this.logger, 'meta_send', 'Meta send measured', () =>
        driver.send(
          { accountExternalId: externalAccountId, accessToken: token.toString() },
          toOutbound(channel, message),
        ),
      );
    } catch (error) {
      await this.recordSendCredentialRejection(storeId, connectionId, ciphertext, error);
      throw error;
    } finally {
      token.fill(0);
    }
  }

  // The typing sign is a courtesy: a failure is logged and never stops the reply it precedes.
  async showMetaTyping(
    storeId: string,
    target: {
      connectionId: string;
      channel: OutboundMessage['channel'];
      recipientExternalId: string;
    },
  ) {
    const { connectionId, channel, recipientExternalId } = target;
    // WhatsApp has no typing sign.
    if (channel === 'whatsapp') return;
    try {
      const prepared = await this.prepareMetaSend(storeId, connectionId, channel);
      if (await this.stores.isSuspended(storeId)) return;
      await this.useMetaToken(prepared, 'meta_typing', (driver, credentials) =>
        driver.showTyping(credentials, { channel, recipientExternalId }),
      );
    } catch (error) {
      this.logger.warn({ message: 'Typing sign failed', storeId, error: String(error) });
    }
  }

  replyToMetaComment(
    prepared: PreparedMetaSend,
    comment: Parameters<CommentDriver['replyToComment']>[1],
  ) {
    return this.useMetaToken(prepared, 'meta_comment_reply', (driver, credentials) =>
      driver.replyToComment(credentials, comment),
    );
  }

  sendMetaPrivateReply(
    prepared: PreparedMetaSend,
    comment: Parameters<CommentDriver['sendPrivateReply']>[1],
  ) {
    return this.useMetaToken(prepared, 'meta_private_reply', (driver, credentials) =>
      driver.sendPrivateReply(credentials, comment),
    );
  }

  setMetaCommentHidden(
    prepared: PreparedMetaSend,
    comment: Parameters<CommentDriver['setCommentHidden']>[1],
  ) {
    return this.useMetaToken(prepared, 'meta_comment_hide', (driver, credentials) =>
      driver.setCommentHidden(credentials, comment),
    );
  }

  private async useMetaToken<T>(
    prepared: PreparedMetaSend,
    metric: string,
    call: (
      driver: NonNullable<ChannelConnectionsService['driver']>,
      credentials: { accessToken: string; accountExternalId: string },
    ) => Promise<T>,
  ): Promise<T> {
    if (hasDatabaseTransactionScope()) throw connectionError('CHANNEL_SEND_INSIDE_TRANSACTION');
    if (!this.driver) throw connectionError('META_CHANNEL_NOT_CONFIGURED');
    const { storeId, connectionId, ciphertext, externalAccountId, keyVersion } = prepared;
    const token = this.encryption.decrypt(
      { owner: 'store', storeId, purpose: 'channel-access-token' },
      { ciphertext, keyVersion },
    );
    const driver = this.driver;
    try {
      return await measureVendorCall(this.logger, metric, 'Meta comment call measured', () =>
        call(driver, { accessToken: token.toString(), accountExternalId: externalAccountId }),
      );
    } catch (error) {
      await this.recordSendCredentialRejection(storeId, connectionId, ciphertext, error);
      throw error;
    } finally {
      token.fill(0);
    }
  }

  async fetchMetaProfile(prepared: PreparedMetaSend, externalId: string) {
    if (hasDatabaseTransactionScope()) throw connectionError('CHANNEL_SEND_INSIDE_TRANSACTION');
    if (!this.driver) throw connectionError('META_CHANNEL_NOT_CONFIGURED');
    const { storeId, ciphertext, keyVersion, channel } = prepared;
    // WhatsApp gives no profile lookup; the sender's number is the identity.
    if (channel === 'whatsapp') return null;
    const token = this.encryption.decrypt(
      { owner: 'store', storeId, purpose: 'channel-access-token' },
      { ciphertext, keyVersion },
    );
    const driver = this.driver;
    try {
      return await measureVendorCall(this.logger, 'meta_profile', 'Meta profile measured', () =>
        driver.fetchProfile(token.toString(), { channel, externalId }),
      );
    } finally {
      token.fill(0);
    }
  }

  async downloadMetaMedia(prepared: PreparedMetaSend, url: string, maxBytes: number) {
    if (hasDatabaseTransactionScope()) throw connectionError('CHANNEL_SEND_INSIDE_TRANSACTION');
    if (!this.driver) throw connectionError('META_CHANNEL_NOT_CONFIGURED');
    const { storeId, ciphertext, keyVersion } = prepared;
    const token = this.encryption.decrypt(
      { owner: 'store', storeId, purpose: 'channel-access-token' },
      { ciphertext, keyVersion },
    );
    const driver = this.driver;
    try {
      return await measureVendorCall(this.logger, 'meta_media', 'Meta media measured', () =>
        driver.downloadMedia(token.toString(), url, maxBytes),
      );
    } finally {
      token.fill(0);
    }
  }

  private async recordSendCredentialRejection(
    storeId: string,
    connectionId: string,
    ciphertext: Buffer,
    error: unknown,
  ) {
    if (!(error instanceof MetaRequestError) || error.code !== 'auth_error') return;
    try {
      await this.recordRejectedToken(storeId, connectionId, ciphertext);
    } catch {
      // A bookkeeping failure must not turn a confirmed provider rejection into a pending send.
      this.logger.error('Could not record the rejected Meta credential');
    }
  }

  async recordRejectedToken(storeId: string, channelConnectionId: string, ciphertext: Buffer) {
    await this.transaction.runLocked(storeId, async () => {
      const current = await this.repository.activeMetaToken(storeId, channelConnectionId);
      if (!current?.ciphertext?.equals(ciphertext)) return;
      const now = this.clock.now();
      await this.repository.markNeedsReconnect(storeId, channelConnectionId, now);
      await this.outbox.publish({
        type: 'channel.needs_reconnect',
        storeId,
        occurredAt: now.toISOString(),
        payload: { channelConnectionId },
      });
      await this.notifications.notify(storeId, {
        type: 'channel.needs_reconnect',
        category: 'fix_now',
        recipientPermission: 'storeSettings.edit',
        title: 'Reconnect a channel',
        dedupeKey: `channel.needs_reconnect:${channelConnectionId}:${now.toISOString().slice(0, 10)}`,
      });
    });
  }

  async disconnect(
    storeId: string,
    channelConnectionId: string,
    access: StoreAccess,
  ): Promise<void> {
    if (!this.team.canManageChannelConnections(access))
      throw connectionError('CHANNEL_CONNECTION_ROLE_REQUIRED');
    const now = this.clock.now();
    const disconnected = await this.transaction.runLocked(storeId, async () => {
      const previous = await this.repository.disconnect(storeId, channelConnectionId, now);
      if (!previous) throw connectionError('CHANNEL_CONNECTION_NOT_FOUND');
      await this.outbox.publish({
        type: 'channel.disconnected',
        storeId,
        occurredAt: now.toISOString(),
        payload: { channelConnectionId },
      });
      // An Instagram account messages through its linked Page, which stays subscribed while
      // either connection to that Page is live.
      const pageId =
        previous.kind === 'facebook_page'
          ? previous.externalAccountId
          : previous.linkedPageExternalId;
      if (pageId && previous.ciphertext && previous.keyVersion !== null)
        await this.pageSubscriptions.keepForDisconnect(storeId, pageId, {
          ciphertext: previous.ciphertext,
          keyVersion: previous.keyVersion,
        });
      return pageId;
    });
    if (!disconnected) return;
    try {
      await this.pageSubscriptions.unsubscribeDisconnectedPage(storeId, disconnected);
    } catch {
      // The disconnect is done; the daily reconciliation retries the unsubscribe.
      this.logger.error('Could not unsubscribe the Page after disconnect');
    }
  }
}
