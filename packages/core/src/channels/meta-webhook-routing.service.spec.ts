import { describe, expect, it, vi } from 'vitest';

import type { WhatsAppTemplateEvent } from '@dakly/providers/channel/channel-driver';

import { MetaWebhookRoutingService } from './meta-webhook-routing.service';

vi.mock('../platform/config/env', () => ({ loadEnv: () => ({ META_APP_ID: 'app-1' }) }));

const templateEvent: WhatsAppTemplateEvent = {
  accountExternalId: 'waba-1',
  externalTemplateId: 'tpl-1',
  status: 'rejected',
  rejectionReason: 'INVALID_FORMAT',
};

const message = {
  channel: 'whatsapp' as const,
  accountExternalId: 'waba-1',
  externalConversationId: 'c1',
  externalMessageId: 'm1',
  senderExternalId: '8801712345678',
  text: 'hello',
  attachments: [],
  referral: null,
  sentAt: new Date('2026-12-01T10:00:00Z'),
};

function setup(parsed: { templates: WhatsAppTemplateEvent[]; messages: (typeof message)[] }) {
  const finish = vi.fn();
  const receiveInboundMessage = vi.fn().mockResolvedValue('stored');
  const applyMetaEvent = vi.fn().mockResolvedValue(true);
  const none = () => [];
  const service = new MetaWebhookRoutingService(
    {
      findReceived: async () => ({ payload: {}, receivedAt: new Date() }),
      findStoresForAccounts: async () => [
        { kind: 'whatsapp', externalAccountId: 'waba-1', storeId: 'store-1' },
      ],
      finish,
    } as never,
    {
      parseWebhook: () => parsed.messages,
      parseReceipts: none,
      parsePostbacks: none,
      parseRemovals: none,
      parseOwnerMessages: none,
      parseComments: none,
      parseTemplateEvents: () => parsed.templates,
    },
    { now: () => new Date('2026-12-01T10:00:01Z') } as never,
    { receiveInboundMessage } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { storeForAccount: async () => 'store-1', applyMetaEvent } as never,
  );
  return { service, finish, receiveInboundMessage, applyMetaEvent };
}

describe('MetaWebhookRoutingService', () => {
  it('routes a template change and a message batched in one delivery', async () => {
    const { service, finish, receiveInboundMessage, applyMetaEvent } = setup({
      templates: [templateEvent],
      messages: [message],
    });

    await service.process('event-1', false);

    expect(applyMetaEvent).toHaveBeenCalledWith('store-1', templateEvent);
    expect(receiveInboundMessage).toHaveBeenCalledOnce();
    expect(finish).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({ status: 'processed' }),
    );
  });

  it('finishes a delivery of template changes alone as processed', async () => {
    const { service, finish } = setup({ templates: [templateEvent], messages: [] });

    await service.process('event-1', false);

    expect(finish).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({ status: 'processed' }),
    );
  });
});
