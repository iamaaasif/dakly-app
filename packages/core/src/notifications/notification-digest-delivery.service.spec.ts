import 'reflect-metadata';

import { afterEach, expect, it, vi } from 'vitest';

import { MetaRequestError } from '@dakly/providers/channel/channel-driver';

import type { AuditService } from '../audit/audit.service';
import type { ChannelConnectionsService } from '../channels/channel-connections.service';
import type { WhatsAppTemplateLookupService } from '../whatsapp-templates/whatsapp-template-lookup.service';
import { NotificationDigestDeliveryService } from './notification-digest-delivery.service';

const storeId = '019c01ea-cf15-7d31-a7f5-d73d66007ad8';
const target = {
  ownerUserId: '019c01ea-cf15-7d31-a7f5-d73d66007ad9',
  cadence: 'daily',
  day: '2026-12-03',
} as const;
const connectionId = '019c01ea-cf15-7d31-a7f5-d73d66007ada';
const templateId = '019c01ea-cf15-7d31-a7f5-d73d66007adb';

vi.mock('../platform/config/env', () => ({
  loadEnv: () => ({
    metaChannel: { driver: 'fake' },
    WHATSAPP_DIGEST_STORE_ID: process.env.WHATSAPP_DIGEST_STORE_ID,
    WHATSAPP_DIGEST_CONNECTION_ID: process.env.WHATSAPP_DIGEST_CONNECTION_ID,
    WHATSAPP_DIGEST_TEMPLATE_ID: process.env.WHATSAPP_DIGEST_TEMPLATE_ID,
  }),
}));

afterEach(() => vi.unstubAllEnvs());

function fixture() {
  vi.stubEnv('WHATSAPP_DIGEST_STORE_ID', storeId);
  vi.stubEnv('WHATSAPP_DIGEST_CONNECTION_ID', connectionId);
  vi.stubEnv('WHATSAPP_DIGEST_TEMPLATE_ID', templateId);
  const records: Awaited<ReturnType<AuditService['history']>> = [];
  const audit = {
    history: async () => records,
    record: vi.fn<AuditService['record']>().mockImplementation(async (_storeId, entry) => {
      records.push({
        id: storeId,
        actorType: 'system',
        actorStaffId: null,
        actorUserId: null,
        reason: entry.reason ?? null,
        before: entry.before ?? null,
        after: entry.after ?? null,
        createdAt: new Date(),
      });
    }),
  };
  const channels = {
    prepareMetaSend: vi
      .fn<ChannelConnectionsService['prepareMetaSend']>()
      .mockResolvedValue({
        storeId,
        connectionId,
        channel: 'whatsapp',
        ciphertext: Buffer.alloc(0),
        externalAccountId: '1',
        keyVersion: 1,
      }),
    sendMetaMessage: vi
      .fn<ChannelConnectionsService['sendMetaMessage']>()
      .mockResolvedValue({ externalMessageId: 'fake-receipt' }),
  };
  const templates = {
    check: vi
      .fn<WhatsAppTemplateLookupService['check']>()
      .mockResolvedValue({
        template: {
          templateId,
          name: 'owner_digest',
          language: 'bn',
          renderBody: () => 'Bangla digest',
        },
      }),
  };
  const recipients = {
    authorizeDispatch: async <T>(
      _storeId: string,
      _owner: string,
      claim: (phone: string) => Promise<T>,
    ) => claim('01712345678'),
  };
  const digests = {
    isCurrentTarget: vi.fn(async () => true),
    prepareWhatsApp: async () => ({
      ...target,
      content: {
        orders: '3',
        marketingRevenue: '৳0',
        chatsNeedingAttention: '0',
        totalOwed: '৳4',
        suggestion: 'Check orders',
      },
    }),
  };
  return {
    audit,
    channels,
    digests,
    service: new NotificationDigestDeliveryService(audit, channels, templates, recipients, digests),
  };
}

it('fails closed without a configured template', async () => {
  const { channels, service } = fixture();
  vi.stubEnv('WHATSAPP_DIGEST_TEMPLATE_ID', undefined);
  await service.dispatch(storeId, target);
  expect(channels.sendMetaMessage).not.toHaveBeenCalled();
});

it('leaves an unknown provider result for reconciliation and never resubmits the period', async () => {
  const { audit, channels, service } = fixture();
  channels.sendMetaMessage.mockRejectedValue(new MetaRequestError('unavailable'));
  await service.dispatch(storeId, target);
  await service.dispatch(storeId, target);
  expect(channels.sendMetaMessage).toHaveBeenCalledOnce();
  expect(audit.record).toHaveBeenLastCalledWith(
    storeId,
    expect.objectContaining({
      after: { state: 'unconfirmed' },
      reason: 'daily.2026-12-03',
    }),
  );
});

it('checks the current target again before claiming and sending', async () => {
  const { audit, channels, digests, service } = fixture();
  digests.isCurrentTarget.mockResolvedValue(false);
  await service.dispatch(storeId, target);
  expect(audit.record).not.toHaveBeenCalled();
  expect(channels.sendMetaMessage).not.toHaveBeenCalled();
});
