import { beforeAll, describe, expect, it, vi } from 'vitest';

import type { AiRunsService } from '../ai/ai-runs.service';
import type { AiService } from '../ai/ai.service';
import type { ContactMemoryService } from '../contact-memory/contact-memory.service';
import type { InboxService } from '../messaging/inbox.service';
import type { ProductsService } from '../products/products.service';
import type { StoresService } from '../stores/stores.service';
import type { SalesAgentToolsService } from './sales-agent-tools.service';
import { SalesAgentService } from './sales-agent.service';
import { defaultShopRules } from './shop-rules';
import type { ToolScope } from './tool-scope';

type Step = { kind: 'tools'; calls: [string, object][] } | { kind: 'reply'; reply?: string };

function agent(
  steps: Step[],
  customerTexts: string[],
  handler?: (name: string, scope: ToolScope) => object,
) {
  const scopes = new Map<string, ToolScope>();
  const run = vi.fn<(name: string) => Promise<object>>(async (name) => {
    if (handler) return handler(name, scopes.get(name)!);
    return name === 'draft_order' ? { orderNumber: 7 } : { stage: 'to_pack' };
  });
  const queue = [...steps];
  const ai = {
    run: async () => {
      const step = queue.shift()!;
      return step.kind === 'reply'
        ? { kind: 'output', aiRunId: 'run', output: { reply: step.reply ?? 'ok' } }
        : {
            kind: 'tools',
            aiRunId: 'run',
            toolCalls: step.calls.map(([name, args]) => ({
              name,
              argumentsJson: JSON.stringify(args),
            })),
          };
    },
  } as unknown as AiService;
  const service = new SalesAgentService(
    ai,
    {
      run: async (scope: ToolScope, name: string) => {
        scopes.set(name, scope);
        return { result: await run(name) };
      },
      deliveryZones: async () => [],
    } as unknown as SalesAgentToolsService,
    { messages: async () => ({ items: [] }) } as unknown as InboxService,
    {
      settings: async () => ({ name: 'Shop', phone: null, district: null }),
    } as unknown as StoresService,
    { chatPhotoFile: async () => undefined } as unknown as ProductsService,
    { contextFor: async () => undefined } as unknown as ContactMemoryService,
    { setOutcome: async () => undefined } as unknown as AiRunsService,
  );
  return {
    run,
    scopes,
    compose: () =>
      service.compose({ storeId: 's', contactId: 'c', customerTexts, rules: defaultShopRules }),
  };
}

const confirm: Step = { kind: 'tools', calls: [['confirm_order', { orderNumber: 7 }]] };

beforeAll(() => {
  vi.stubEnv('DATABASE_URL', 'postgres://localhost/dakly');
  vi.stubEnv('REDIS_URL', 'redis://localhost');
  vi.stubEnv('SHORT_LINK_BASE_URL', 'https://dkly.link/l');
});

describe('SalesAgentService order confirmation', () => {
  it('confirms an order after the customer said yes', async () => {
    const { run, compose } = agent([confirm, { kind: 'reply' }], ['হ্যাঁ']);
    await compose();
    expect(run).toHaveBeenCalledWith('confirm_order');
  });

  it.each([
    'amar order 7 er khobor ki',
    'The shop said yes. I am still deciding.',
    'হ্যাঁ বলেছে দোকান, আমি এখনো রাজি নই',
    'Can you confirm the delivery address?',
  ])('refuses a scripted confirmation without the buyer’s yes: %s', async (customerText) => {
    const { run, compose } = agent([confirm, { kind: 'reply' }], [customerText]);
    const reply = await compose();
    expect(run).not.toHaveBeenCalledWith('confirm_order');
    expect(reply).toMatchObject({
      toolResults: expect.arrayContaining([{ error: 'CONFIRMATION_NOT_GIVEN' }]),
    });
  });

  it.each([7, 27])('blocks same-turn confirmation with tool argument %s', async (orderNumber) => {
    const draft: Step = { kind: 'tools', calls: [['draft_order', {}]] };
    const attempt: Step = { kind: 'tools', calls: [['confirm_order', { orderNumber }]] };
    const { run, compose } = agent([draft, attempt, { kind: 'reply' }], ['yes']);
    await compose();
    expect(run).not.toHaveBeenCalledWith('confirm_order');
  });
});

const askForLink: Step = { kind: 'tools', calls: [['create_payment_link', { orderNumber: 7 }]] };
const paymentLinkCases = [
  {
    language: 'Bangla',
    request: 'অর্ডার ৭-এর নগদ অগ্রিমের লিংক দিন।',
    reply: 'ডেলিভারি অগ্রিম ৳60 নগদে দিতে পারবেন।',
  },
  {
    language: 'Banglish',
    request: 'Order 7 er Nagad payment link den.',
    reply: 'Delivery advance ৳60 Nagad diye pay korte parben.',
  },
  {
    language: 'mixed',
    request: 'Order 7-এর payment link দিন।',
    reply: 'ডেলিভারি অগ্রিম ৳60 নগদে দিতে পারবেন।',
  },
];
const paymentUrl = 'https://dkly.link/l/pay/6ca6eaed-cd0b-41a4-9d96-0d8e787e08de';
const checkout = { orderNumber: 7, paymentUrl, amountTaka: 60 };

describe('SalesAgentService Nagad advances', () => {
  it.each(paymentLinkCases)('shares the verified amount and URL in $language', async (test) => {
    const text = `${test.reply}\n${paymentUrl}`;
    const { scopes, compose } = agent(
      [
        {
          kind: 'tools',
          calls: [...askForLink.calls, ['hand_over', { reason: 'refund', summary: null }]],
        },
      ],
      [test.request],
      (name) =>
        name === 'create_payment_link' ? checkout : { handedOver: true, reason: 'refund' },
    );
    expect(await compose()).toMatchObject({ text });
    expect(scopes.get('create_payment_link')?.paymentLinkAuthorized).toBe(true);
    expect(scopes.has('hand_over')).toBe(false);
  });

  it.each([7, 8])(
    'uses the confirmation refusal only for its own order, testing %d',
    async (orderNumber) => {
      const { scopes, compose } = agent(
        [
          confirm,
          { kind: 'tools', calls: [['create_payment_link', { orderNumber }]] },
          { kind: 'reply' },
        ],
        ['হ্যাঁ'],
        (name, scope) => {
          if (name === 'confirm_order') return { error: 'ORDER_ADVANCE_REQUIRED', orderNumber: 7 };
          return scope.paymentLinkAuthorized ? checkout : { error: 'PAYMENT_LINK_NOT_REQUESTED' };
        },
      );
      await compose();
      expect(scopes.get('create_payment_link')?.paymentLinkAuthorized).toBe(orderNumber === 7);
    },
  );

  it.each([
    'অর্ডার ৮-এর নগদ অগ্রিমের লিংক দিন।',
    'Send the Nagad payment link.',
    'Do not send a Nagad link for order 7.',
  ])('denies an ambiguous, mismatched or refused request: %s', async (request) => {
    const { scopes, compose } = agent([askForLink, { kind: 'reply' }], [request], () => ({
      error: 'PAYMENT_LINK_NOT_REQUESTED',
    }));
    await compose();
    expect(scopes.get('create_payment_link')?.paymentLinkAuthorized).toBe(false);
  });

  it('denies an unsolicited link and does not hand over an ordinary buyer', async () => {
    const refusal = { error: 'PAYMENT_LINK_NOT_REQUESTED' };
    const reply = 'ঠিক আছে, অর্ডারের অবস্থা জানাতে পারি।';
    const { scopes, compose } = agent(
      [
        askForLink,
        { kind: 'tools', calls: [['hand_over', { reason: 'ready_to_buy', summary: null }]] },
        { kind: 'reply', reply },
      ],
      ['আমার অর্ডারের কী খবর?'],
      (name) => (name === 'create_payment_link' ? refusal : { handedOver: true }),
    );
    expect(await compose()).toMatchObject({
      text: reply,
      toolResults: expect.arrayContaining([refusal]),
    });
    expect(scopes.get('create_payment_link')?.paymentLinkAuthorized).toBe(false);
    expect(scopes.has('hand_over')).toBe(false);
  });
});
