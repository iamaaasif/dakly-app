import { describe, expect, it } from 'vitest';

import type { BillingService } from '../billing/billing.service';
import type { ContactsService } from '../contacts/contacts.service';
import type { KillSwitchesService } from '../kill-switches/kill-switches.service';
import type { InboxService } from '../messaging/inbox.service';
import type { LaterLeadsService } from '../messaging/later-leads.service';
import type { MessagingService } from '../messaging/messaging.service';
import type { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import { AppError } from '../platform/errors/app-error';
import type { ProductsService } from '../products/products.service';
import type { StoresService } from '../stores/stores.service';
import type { WhatsAppTemplatesService } from '../whatsapp-templates/whatsapp-templates.service';
import type { AiAgentSettingsRepository } from './ai-agent-settings.repository';
import { LaterLeadFollowUpService } from './later-lead-follow-up.service';
import type { ReplyEligibilityService } from './reply-eligibility.service';
import { defaultShopRules } from './shop-rules';

type Message = Parameters<MessagingService['queueChannelMessage']>[1];
const receivedAt = new Date('2026-11-21T11:00:00Z');
const closesAt = new Date('2026-11-22T11:00:00Z');
const lead = {
  messageId: 'inbound',
  receivedAt: receivedAt.toISOString(),
  productId: 'product',
  productName: 'Jamdani',
  language: 'en',
} as const;

function fake(
  options: {
    reply?: boolean;
    order?: boolean;
    optedOut?: boolean;
    available?: number;
    closed?: boolean;
    channel?: 'messenger' | 'whatsapp';
    template?: boolean;
    firstQueueFailure?: Error;
  } = {},
) {
  const sent: Message[] = [];
  const finished = new Set<string>();
  const stores = options.firstQueueFailure ? ['store', 'another-store'] : ['store'];
  let firstQueueFailure = options.firstQueueFailure;
  const service = new LaterLeadFollowUpService(
    {
      enabled: async () => ({ testers: [], rules: defaultShopRules }),
    } as unknown as AiAgentSettingsRepository,
    {
      latestTurn: async () => ({
        contactId: 'contact',
        channel: options.channel ?? 'messenger',
        connectionId: 'channel',
        responder: 'ai',
        windowExpiresAt: closesAt,
        latest: { id: options.reply ? 'newer' : lead.messageId, senderIdentityId: 'identity' },
      }),
    } as unknown as InboxService,
    {
      queueChannelMessage: async (storeId: string, message: Message) => {
        if (storeId === 'store' && firstQueueFailure) {
          const error = firstQueueFailure;
          firstQueueFailure = undefined;
          throw error;
        }
        sent.push(message);
      },
    } as unknown as MessagingService,
    {
      getManyForChat: async () => [
        {
          id: 'product',
          isStockTracked: true,
          stockStatus: 'in_stock',
          variants: [{ available: options.available ?? 2, pricePoisha: 175050 }],
        },
      ],
    } as unknown as ProductsService,
    {
      isCurrent: async () => !options.order && !options.reply,
      dueIds: async () => stores.map((storeId) => ({ storeId, conversationId: 'conversation' })),
      due: async (storeId: string) =>
        finished.has(storeId) ? undefined : { lead, temperature: 'hot', contactId: 'contact' },
      finish: async (storeId: string) => {
        finished.add(storeId);
      },
    } as unknown as LaterLeadsService,
    { lockForConsent: async () => {} } as unknown as ContactsService,
    {
      isAnswerable: async () => true,
      mayContact: async () => !options.optedOut,
    } as unknown as ReplyEligibilityService,
    {
      restartTemplate: async () =>
        options.template
          ? {
              templateId: 'approved',
              name: 'reopen',
              language: 'en',
              text: 'Please reply if you need help.',
              parameters: [],
            }
          : undefined,
    } as unknown as WhatsAppTemplatesService,
    {
      settings: async () => ({ extensions: ['chats'] }),
      isWorkObsolete: async () => false,
    } as unknown as StoresService,
    { isReadOnly: async () => false } as unknown as BillingService,
    { isPaused: async () => false } as unknown as KillSwitchesService,
    {
      now: () => new Date(options.closed ? '2026-11-22T12:00:00Z' : '2026-11-22T09:00:00Z'),
    } as Clock,
    { runLocked: (_storeId: string, work: () => Promise<unknown>) => work() } as StoreTransaction,
  );
  return { service, sent };
}

describe('LaterLeadFollowUpService', () => {
  it('queues one follow-up with the fresh price across repeated sweeps', async () => {
    const { service, sent } = fake();
    await service.sendDue();
    await service.sendDue();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ operationKey: 'later-lead:inbound', category: 'staff_reply' });
    expect(sent[0]?.content).toContain('৳1,750.50');
  });

  it.each([
    { reply: true },
    { order: true },
    { optedOut: true },
    { available: 0 },
    { closed: true },
    { channel: 'whatsapp' as const, closed: true },
  ])('sends nothing with %j', async (options) => {
    const { service, sent } = fake(options);
    await service.sendDue();
    expect(sent).toEqual([]);
  });

  it('closes a terminal delivery refusal and continues to other stores', async () => {
    const { service, sent } = fake({
      firstQueueFailure: new AppError('CONVERSATION_NOT_FOUND', {
        status: 404,
        message: 'Missing',
      }),
    });
    await service.sendDue();
    await service.sendDue();
    expect(sent).toHaveLength(1);
  });

  it('lets the job retry a transient failure after processing the other stores', async () => {
    const outage = new Error('outage');
    const { service, sent } = fake({ firstQueueFailure: outage });
    await expect(service.sendDue()).rejects.toBe(outage);
    expect(sent).toHaveLength(1);
    await service.sendDue();
    expect(sent).toHaveLength(2);
  });

  it('uses only the approved fixed WhatsApp template after the window closes', async () => {
    const { service, sent } = fake({ channel: 'whatsapp', closed: true, template: true });
    await service.sendDue();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      content: 'Please reply if you need help.',
      template: { templateId: 'approved', parameters: [] },
    });
  });
});
