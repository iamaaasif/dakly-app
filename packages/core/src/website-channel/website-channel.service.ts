import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';

import type { StoreAccess } from '@dakly/contracts/team';
import {
  websiteChannelSettingsSchema,
  type WebsiteChannel,
  type WebsiteChannelSettings,
  type WebsiteChannelWithKey,
} from '@dakly/contracts/website-channel';

import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import { OutboxService } from '../platform/outbox/outbox.service';
import { TeamService } from '../team/team.service';
import { WEBSITE_CHANNEL_ERRORS } from './website-channel.errors';
import { WebsiteChannelRepository } from './website-channel.repository';
import { generateSiteKey, hashSiteKey, siteKeyHint } from './website-site-key';

const storedSettingsSchema = websiteChannelSettingsSchema.extend({ siteKeyHint: z.string() });

const WIDGET_SEEN_REFRESH_MS = 60 * 60 * 1000;

type Row = NonNullable<Awaited<ReturnType<WebsiteChannelRepository['find']>>>;

function websiteError(code: keyof typeof WEBSITE_CHANNEL_ERRORS) {
  return new AppError(code, WEBSITE_CHANNEL_ERRORS[code]);
}

function toChannel(row: Row): WebsiteChannel {
  const { siteKeyHint: hint, ...settings } = storedSettingsSchema.parse(row.settings);
  return {
    ...settings,
    channelConnectionId: row.id,
    isAiLive: row.isAiLive,
    siteKeyHint: hint,
    widgetSeenAt: row.widgetSeenAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

@Injectable()
export class WebsiteChannelService {
  constructor(
    @Inject(WebsiteChannelRepository) private readonly repository: WebsiteChannelRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(OutboxService) private readonly outbox: OutboxService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async get(storeId: string): Promise<WebsiteChannel | null> {
    const row = await this.repository.find(storeId);
    return row ? toChannel(row) : null;
  }

  async enable(
    storeId: string,
    access: StoreAccess,
    userId: string | null,
    settings: WebsiteChannelSettings,
  ): Promise<WebsiteChannelWithKey> {
    this.requireManager(access);
    const siteKey = generateSiteKey();
    const now = this.clock.now();
    return this.transaction.run(storeId, async () => {
      const row = await this.repository.insert(storeId, {
        keyHash: hashSiteKey(siteKey),
        settings: { ...settings, siteKeyHint: siteKeyHint(siteKey) },
        userId,
        now,
      });
      if (!row) throw websiteError('WEBSITE_CHANNEL_EXISTS');
      await this.outbox.publish({
        type: 'channel.connected',
        storeId,
        occurredAt: now.toISOString(),
        payload: { channelConnectionId: row.id },
      });
      return { ...toChannel(row), siteKey };
    });
  }

  async updateSettings(
    storeId: string,
    access: StoreAccess,
    settings: WebsiteChannelSettings,
  ): Promise<WebsiteChannel> {
    this.requireManager(access);
    return this.transaction.run(storeId, async () => {
      const current = await this.requireChannel(storeId);
      const hint = storedSettingsSchema.parse(current.settings).siteKeyHint;
      const row = await this.repository.update(
        storeId,
        { settings: { ...settings, siteKeyHint: hint } },
        this.clock.now(),
      );
      if (!row) throw websiteError('WEBSITE_CHANNEL_NOT_FOUND');
      return toChannel(row);
    });
  }

  // The old key stops working at once: a leaked key is cut off by rotating it.
  async rotateKey(storeId: string, access: StoreAccess): Promise<WebsiteChannelWithKey> {
    this.requireManager(access);
    const siteKey = generateSiteKey();
    return this.transaction.run(storeId, async () => {
      const current = await this.requireChannel(storeId);
      const settings = storedSettingsSchema.parse(current.settings);
      const row = await this.repository.update(
        storeId,
        {
          settings: { ...settings, siteKeyHint: siteKeyHint(siteKey) },
          keyHash: hashSiteKey(siteKey),
        },
        this.clock.now(),
      );
      if (!row) throw websiteError('WEBSITE_CHANNEL_NOT_FOUND');
      return { ...toChannel(row), siteKey };
    });
  }

  // Public routes only. The store comes from the key and nowhere else (docs/adr/0014).
  async resolveSiteKey(siteKey: string) {
    const keyHash = hashSiteKey(siteKey);
    const storeId = await this.repository.findStoreIdByKeyHash(keyHash);
    if (!storeId) return null;
    const row = await this.repository.findByKeyHash(storeId, keyHash);
    return row ? { storeId, ...toChannel(row) } : null;
  }

  async recordWidgetSeen(storeId: string, channelConnectionId: string) {
    const now = this.clock.now();
    await this.repository.markWidgetSeen(
      storeId,
      channelConnectionId,
      now,
      new Date(now.getTime() - WIDGET_SEEN_REFRESH_MS),
    );
  }

  // For a visitor token: the connection must still exist, so disconnecting turns tokens off.
  async resolveConnection(storeId: string, channelConnectionId: string) {
    const row = await this.repository.findById(storeId, channelConnectionId);
    return row ? { storeId, ...toChannel(row) } : null;
  }

  private async requireChannel(storeId: string) {
    const row = await this.repository.find(storeId);
    if (!row) throw websiteError('WEBSITE_CHANNEL_NOT_FOUND');
    return row;
  }

  private requireManager(access: StoreAccess) {
    if (!this.team.canManageChannelConnections(access))
      throw websiteError('WEBSITE_CHANNEL_ROLE_REQUIRED');
  }
}
