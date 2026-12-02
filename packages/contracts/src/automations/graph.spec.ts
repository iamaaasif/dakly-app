import { describe, expect, it } from 'vitest';

import { isChannelSendable } from './catalogue';
import { automationGraphSchema } from './graph';
import { automationTemplates } from './templates';

const send = {
  kind: 'send',
  category: 'marketing',
  channels: ['sms'],
  message: { text: 'নুসরাত, নতুন কালেকশন এসেছে: {link}', buttons: [] },
  ifNotReachable: 'skip',
  reviewBeforeSending: false,
  next: 'end',
} as const;

function workflow(steps: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return {
    trigger: { key: 'consent_given', filters: [] },
    reEntry: { rule: 'every_days', days: 30 },
    workflowFilters: [],
    goal: { kind: 'placed_order' },
    exitConditions: [],
    firstStepKey: 'start',
    steps,
    ...extra,
  };
}

function wait(minutes: number, next: string) {
  return { kind: 'wait', wait: { until: 'duration', minutes }, next };
}

function messages(result: ReturnType<typeof automationGraphSchema.safeParse>) {
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe('automationGraphSchema', () => {
  it.each(Object.entries(automationTemplates))('accepts the %s template', (_key, template) => {
    expect(automationGraphSchema.parse(template.graph)).toEqual(template.graph);
  });

  it('uses Messenger buttons with an SMS link fallback in both COD confirmation steps', () => {
    const { steps } = automationTemplates.cod_order_confirmation.graph;
    for (const step of [steps.ask, steps.remind]) {
      expect(step).toMatchObject({
        channels: ['messenger', 'sms'],
        category: 'transactional',
        message: {
          text: expect.stringContaining('{confirm_link}'),
          messengerText: expect.stringContaining('{order_number}'),
          buttons: [
            { key: 'confirm', label: 'Confirm order' },
            { key: 'cancel', label: 'Cancel order' },
          ],
        },
      });
    }
  });

  it('accepts a random split whose paths add up to 100%', () => {
    const graph = workflow({
      start: {
        kind: 'random_split',
        paths: [
          { percent: 50, next: 'a' },
          { percent: 30, next: 'b' },
          { percent: 20, next: 'end' },
        ],
      },
      a: send,
      b: { ...send, channels: ['whatsapp', 'sms'] },
      end: { kind: 'exit' },
    });
    expect(automationGraphSchema.safeParse(graph).success).toBe(true);
  });

  it('rejects a path that loops back to an earlier step', () => {
    const graph = workflow({
      start: wait(60, 'message'),
      message: { ...send, next: 'start' },
    });
    expect(messages(automationGraphSchema.safeParse(graph))).toContain(
      'A path loops back to an earlier step',
    );
  });

  it('rejects a loop through the else path of a condition', () => {
    const graph = workflow({
      start: send,
      end: {
        kind: 'condition',
        paths: [{ condition: { kind: 'tapped', stepKey: 'start' }, next: 'done' }],
        elseNext: 'start',
      },
      done: { kind: 'exit' },
    });
    expect(automationGraphSchema.safeParse(graph).success).toBe(false);
  });

  it('rejects a step that leads nowhere', () => {
    const graph = workflow({ start: wait(60, 'message'), message: send });
    expect(messages(automationGraphSchema.safeParse(graph))).toContain(
      'Step message leads to end, which does not exist',
    );
  });

  it('rejects a graph whose first step does not exist', () => {
    const graph = workflow({ end: { kind: 'exit' } });
    expect(messages(automationGraphSchema.safeParse(graph))).toContain(
      'The first step does not exist',
    );
  });

  it('rejects an unknown step kind', () => {
    const graph = workflow({
      start: { kind: 'call_customer', next: 'end' },
      end: { kind: 'exit' },
    });
    expect(automationGraphSchema.safeParse(graph).success).toBe(false);
  });

  it('allows 50 steps and rejects 51', () => {
    const chain = (count: number) => {
      const keys = Array.from({ length: count }, (_, index) => (index ? `step_${index}` : 'start'));
      const steps = keys.map((key, index) => {
        const next = keys[index + 1];
        return [key, next ? wait(1, next) : { kind: 'exit' }];
      });
      return workflow(Object.fromEntries(steps));
    };
    expect(automationGraphSchema.safeParse(chain(50)).success).toBe(true);
    expect(messages(automationGraphSchema.safeParse(chain(51)))).toContain(
      'A workflow has at most 50 steps',
    );
  });

  it('allows 90 days of waiting on a path and rejects more', () => {
    const graph = (lastWaitDays: number) =>
      workflow({
        start: wait(60 * 24 * 60, 'message'),
        message: { ...send, next: 'later' },
        later: wait(lastWaitDays * 24 * 60, 'end'),
        end: { kind: 'exit' },
      });
    expect(automationGraphSchema.safeParse(graph(30)).success).toBe(true);
    expect(messages(automationGraphSchema.safeParse(graph(31)))).toContain(
      'A path waits more than 90 days',
    );
  });

  it('counts the timeout of a wait for a reply towards the 90 days', () => {
    const graph = workflow({
      start: { ...send, next: 'reply' },
      reply: {
        kind: 'wait',
        wait: { until: 'event', event: 'replied', stepKey: 'start', timeoutMinutes: 89 * 24 * 60 },
        next: 'pause',
      },
      pause: wait(2 * 24 * 60, 'end'),
      end: { kind: 'exit' },
    });
    expect(messages(automationGraphSchema.safeParse(graph))).toContain(
      'A path waits more than 90 days',
    );
  });

  it('allows 5 exit conditions and rejects 6', () => {
    const steps = { start: send, end: { kind: 'exit' } };
    const exits = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ kind: 'got_tag', tag: `ট্যাগ ${index}` }));
    const withExits = (count: number) => workflow(steps, { exitConditions: exits(count) });
    expect(automationGraphSchema.safeParse(withExits(5)).success).toBe(true);
    expect(automationGraphSchema.safeParse(withExits(6)).success).toBe(false);
  });

  it('allows 10 condition paths plus else and rejects 11', () => {
    const split = (count: number) =>
      workflow({
        start: {
          kind: 'condition',
          paths: Array.from({ length: count }, () => ({
            condition: { kind: 'placed_order' },
            next: 'end',
          })),
          elseNext: 'end',
        },
        end: { kind: 'exit' },
      });
    expect(automationGraphSchema.safeParse(split(10)).success).toBe(true);
    expect(automationGraphSchema.safeParse(split(11)).success).toBe(false);
  });

  it('allows 4 random paths and rejects 5', () => {
    const split = (count: number) =>
      workflow({
        start: {
          kind: 'random_split',
          paths: Array.from({ length: count }, () => ({ percent: 100 / count, next: 'end' })),
        },
        end: { kind: 'exit' },
      });
    expect(automationGraphSchema.safeParse(split(4)).success).toBe(true);
    expect(automationGraphSchema.safeParse(split(5)).success).toBe(false);
  });

  it('rejects random paths that do not add up to 100%', () => {
    const graph = workflow({
      start: {
        kind: 'random_split',
        paths: [
          { percent: 50, next: 'end' },
          { percent: 40, next: 'end' },
        ],
      },
      end: { kind: 'exit' },
    });
    expect(messages(automationGraphSchema.safeParse(graph))).toContain(
      'Random paths must add up to 100%',
    );
  });

  it('rejects a condition on taps from a step that is not a send step', () => {
    const graph = workflow({
      start: wait(60, 'check'),
      check: {
        kind: 'condition',
        paths: [{ condition: { kind: 'tapped', stepKey: 'start' }, next: 'end' }],
        elseNext: 'end',
      },
      end: { kind: 'exit' },
    });
    expect(messages(automationGraphSchema.safeParse(graph))).toContain(
      'Step check reads start, which is not a send step',
    );
  });

  it('rejects a trigger filter the trigger does not have and a missing required filter', () => {
    const steps = { start: send, end: { kind: 'exit' } };
    const wrongFilter = workflow(steps, {
      trigger: { key: 'consent_given', filters: [{ field: 'first_order' }] },
    });
    const missingFilter = workflow(steps, { trigger: { key: 'tag_added', filters: [] } });
    expect(messages(automationGraphSchema.safeParse(wrongFilter))).toContain(
      'consent_given has no first_order filter',
    );
    expect(messages(automationGraphSchema.safeParse(missingFilter))).toContain(
      'tag_added needs a tag filter',
    );
  });

  it('takes customer spend and order count filters on an order trigger only', () => {
    const steps = { start: send, end: { kind: 'exit' } };
    const filters = [
      { field: 'customer_spend', operator: 'at_least', amountPoisha: 500000 },
      { field: 'customer_orders', operator: 'at_most', count: 0 },
    ];
    expect(
      automationGraphSchema.safeParse(
        workflow(steps, { trigger: { key: 'order_delivered', filters } }),
      ).success,
    ).toBe(true);
    expect(
      messages(
        automationGraphSchema.safeParse(
          workflow(steps, { trigger: { key: 'consent_given', filters } }),
        ),
      ),
    ).toContain('consent_given has no customer_spend filter');
  });

  it('takes spend and order count as conditions', () => {
    const conditions = [
      { kind: 'total_spent', operator: 'at_least', amountPoisha: 1000000 },
      { kind: 'order_count', operator: 'at_least', count: 3 },
    ];
    const graph = workflow({ start: send, end: { kind: 'exit' } }, { workflowFilters: conditions });
    expect(automationGraphSchema.safeParse(graph).success).toBe(true);
  });

  it('rejects a send step that lists a channel twice', () => {
    const graph = workflow({ start: { ...send, channels: ['sms', 'sms'] }, end: { kind: 'exit' } });
    expect(automationGraphSchema.safeParse(graph).success).toBe(false);
  });

  it('accepts Instagram as a send channel and as a reachable condition', () => {
    const graph = workflow({
      start: { ...send, channels: ['messenger', 'instagram', 'sms'] },
      end: { kind: 'exit' },
    });
    expect(automationGraphSchema.safeParse(graph).success).toBe(true);
    expect(isChannelSendable('instagram')).toBe(true);
  });

  describe('WhatsApp template steps', () => {
    const whatsappTemplate = {
      templateId: '0193a3c4-5d1e-7b8f-9a0b-3c4d5e6f7a8b',
      variables: ['রিনা', '#1042'],
    };
    const templated = (channels: string[], message = {}) =>
      workflow({
        start: { ...send, channels, message: { ...send.message, whatsappTemplate, ...message } },
        end: { kind: 'exit' },
      });

    it('is sendable and takes a template on a WhatsApp step', () => {
      expect(isChannelSendable('whatsapp')).toBe(true);
      expect(automationGraphSchema.safeParse(templated(['whatsapp', 'sms'])).success).toBe(true);
    });

    it('refuses a template on a step with no WhatsApp channel', () => {
      expect(automationGraphSchema.safeParse(templated(['sms'])).success).toBe(false);
    });

    it('refuses an order field in a variable when no order starts the workflow', () => {
      const variables = ['রিনা', '{order_number}'];
      expect(
        automationGraphSchema.safeParse(
          templated(['whatsapp'], { whatsappTemplate: { ...whatsappTemplate, variables } }),
        ).success,
      ).toBe(false);
    });
  });

  it('accepts order fields only when an order starts the workflow', () => {
    const steps = {
      start: {
        ...send,
        category: 'transactional',
        message: { text: 'অর্ডার {order_number}', buttons: [] },
      },
      end: { kind: 'exit' },
    };
    expect(messages(automationGraphSchema.safeParse(workflow(steps)))).toEqual([
      'Order fields need a trigger that starts from an order',
    ]);
    const fromOrder = workflow(steps, { trigger: { key: 'order_placed', filters: [] } });
    expect(automationGraphSchema.safeParse(fromOrder).success).toBe(true);
  });
  describe('message_received trigger', () => {
    const trigger = (filters: unknown[]) => ({ key: 'message_received', filters });
    const parse = (filters: unknown[]) =>
      automationGraphSchema.safeParse(
        workflow({ start: send, end: { kind: 'exit' } }, { trigger: trigger(filters) }),
      );

    it('accepts channel, intent and keyword filters together', () => {
      const result = parse([
        { field: 'channel', channels: ['messenger', 'instagram'] },
        { field: 'intent', intents: ['price', 'size_or_stock'] },
        { field: 'keywords', keywords: ['দাম', 'dam koto', 'price', 'pp'] },
      ]);
      expect(messages(result)).toEqual([]);
    });

    it('accepts no filters', () => {
      expect(messages(parse([]))).toEqual([]);
    });

    it('rejects an unknown intent and empty keyword lists', () => {
      expect(parse([{ field: 'intent', intents: ['spam'] }]).success).toBe(false);
      expect(parse([{ field: 'intent', intents: [] }]).success).toBe(false);
      expect(parse([{ field: 'keywords', keywords: [] }]).success).toBe(false);
      expect(parse([{ field: 'keywords', keywords: ['   '] }]).success).toBe(false);
    });

    it('rejects a filter the trigger does not have', () => {
      expect(messages(parse([{ field: 'tag', tag: 'vip' }]))).toContain(
        'message_received has no tag filter',
      );
    });

    it('rejects intent and keyword filters on other triggers', () => {
      const result = automationGraphSchema.safeParse(
        workflow(
          { start: send, end: { kind: 'exit' } },
          {
            trigger: { key: 'consent_given', filters: [{ field: 'keywords', keywords: ['dam'] }] },
          },
        ),
      );
      expect(messages(result)).toContain('consent_given has no keywords filter');
    });
  });
  describe('comment_on_post trigger', () => {
    const parse = (filters: unknown[]) =>
      automationGraphSchema.safeParse(
        workflow(
          { start: send, end: { kind: 'exit' } },
          { trigger: { key: 'comment_on_post', filters } },
        ),
      );

    it('accepts post, product, keyword and intent filters together', () => {
      const result = parse([
        { field: 'post', externalPostIds: ['1001_2002'] },
        { field: 'product', productIds: ['019c01ea-cf15-7d31-a7f5-d73d66007ae6'] },
        { field: 'keywords', keywords: ['দাম কত', 'dam koto', 'price', 'pp'] },
        { field: 'comment_intent', intents: ['price', 'order', 'question'] },
      ]);
      expect(messages(result)).toEqual([]);
    });

    it('accepts no filters', () => {
      expect(messages(parse([]))).toEqual([]);
    });

    it('rejects an unknown intent, an empty post list and a filter the trigger lacks', () => {
      expect(parse([{ field: 'comment_intent', intents: ['spam'] }]).success).toBe(false);
      expect(parse([{ field: 'comment_intent', intents: [] }]).success).toBe(false);
      expect(parse([{ field: 'post', externalPostIds: [] }]).success).toBe(false);
      expect(messages(parse([{ field: 'channel', channels: ['messenger'] }]))).toContain(
        'comment_on_post has no channel filter',
      );
    });

    it('is not a filter other triggers have', () => {
      const result = automationGraphSchema.safeParse(
        workflow(
          { start: send, end: { kind: 'exit' } },
          {
            trigger: {
              key: 'message_received',
              filters: [{ field: 'comment_intent', intents: ['price'] }],
            },
          },
        ),
      );
      expect(messages(result)).toContain('message_received has no comment_intent filter');
    });
  });
  describe('comment reply steps', () => {
    const publicStep = (next: string) => ({
      kind: 'action',
      action: {
        action: 'reply_to_comment',
        lines: ['ইনবক্সে দাম জানিয়ে দিয়েছি', 'Inbox e details dilam', 'Sent you the details'],
      },
      next,
    });
    const privateStep = (next: string, text = 'ধন্যবাদ! Details niche', includeProduct = true) => ({
      kind: 'action',
      action: { action: 'send_private_reply', text, includeProduct },
      next,
    });
    const parse = (steps: Record<string, unknown>, key = 'comment_on_post') =>
      automationGraphSchema.safeParse({
        ...workflow({ start: send, end: { kind: 'exit' } }, { trigger: { key, filters: [] } }),
        firstStepKey: 'a',
        steps,
      });
    const end = { kind: 'exit' };

    it('accepts the private reply first and the public reply after it', () => {
      expect(messages(parse({ a: privateStep('b'), b: publicStep('end'), end }))).toEqual([]);
    });

    it('refuses the private reply after the public one', () => {
      expect(messages(parse({ a: publicStep('b'), b: privateStep('end'), end }))).toContain(
        'Send the private reply before the public one',
      );
    });

    it('refuses either reply outside a comment workflow', () => {
      const result = parse({ a: publicStep('end'), end }, 'message_received');
      expect(messages(result)).toContain('Only a comment_on_post workflow can answer a comment');
    });

    it('refuses a second reply of the same kind', () => {
      const result = parse({ a: publicStep('b'), b: publicStep('end'), end });
      expect(messages(result)).toContain('A comment gets one of each reply');
    });

    it.each([
      ['a price in Bangla', '৪৫০ টাকা, inbox dekhun'],
      ['a price in Banglish', 'Price 450 tk'],
      ['a phone number', 'Call 01712345678'],
    ])('refuses a public wording with %s', (_name, line) => {
      const action = { action: 'reply_to_comment', lines: [line, 'Inbox e dilam'] };
      expect(parse({ a: { kind: 'action', action, next: 'end' }, end }).success).toBe(false);
    });

    it('refuses repeated or too few wordings', () => {
      const lines = (value: string[]) =>
        parse({
          a: { kind: 'action', action: { action: 'reply_to_comment', lines: value }, next: 'end' },
          end,
        }).success;
      expect(lines(['Inbox e dilam'])).toBe(false);
      expect(lines(['Inbox e dilam', 'Inbox e dilam'])).toBe(false);
    });

    it('refuses a typed price in the private reply but allows the product card', () => {
      expect(parse({ a: privateStep('end', 'দাম ৫০০ টাকা'), end }).success).toBe(false);
      expect(parse({ a: privateStep('end', 'Details niche', true), end }).success).toBe(true);
    });
  });
});
