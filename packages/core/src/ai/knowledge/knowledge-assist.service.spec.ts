import { describe, expect, it } from 'vitest';

import type { BillingService } from '../../billing/billing.service';
import type { UsageService } from '../../usage/usage.service';
import type { AiService } from '../ai.service';
import { KnowledgeAssistService } from './knowledge-assist.service';

type Request = {
  purpose: string;
  tier: string;
  input: string;
  output: { safeParse(value: unknown): { success: boolean } };
};

type Consumed = { unit: string; quantity: number; reference: string };

function fixture(
  output: unknown,
  options: { freeDrafts?: boolean; credits?: number; contentLeft?: boolean } = {},
) {
  const { freeDrafts = false, credits = 2, contentLeft = true } = options;
  const requests: Request[] = [];
  const consumed: Consumed[] = [];
  const usage = {
    hasAllowance: (_s: string, unit: string) =>
      Promise.resolve(unit === 'ai_reply_draft' ? freeDrafts : contentLeft),
    consume: (_s: string, event: Consumed) => {
      consumed.push(event);
      return Promise.resolve({});
    },
  } as unknown as UsageService;
  const billing = {
    replyDraftCredits: () => Promise.resolve(credits),
  } as unknown as BillingService;
  const ai = {
    run: (_storeId: string, request: Request) => {
      requests.push(request);
      return Promise.resolve(
        output === undefined
          ? { kind: 'failure', code: 'AI_PAUSED' }
          : { kind: 'output', output, aiRunId: 'run' },
      );
    },
  } as unknown as AiService;
  return { service: new KnowledgeAssistService(ai, usage, billing), requests, consumed };
}

describe('KnowledgeAssistService polish', () => {
  it.each([
    ['ঢাকায় ডেলিভারি ৬০ টাকা, ২ দিন লাগে', 'ঢাকায় ডেলিভারি ৬০ টাকা এবং ২ দিন লাগে।'],
    ['dhakay delivery 60 tk, 2 din lage', 'Dhakay delivery 60 tk, 2 din lage.'],
    ['ঢাকায় delivery 60 টাকা, exchange 7 din', 'ঢাকায় delivery ৬০ টাকা, exchange ৭ দিনের মধ্যে।'],
  ])('returns the polished %s', async (answer, polished) => {
    const { service, requests } = fixture({ answer: polished });
    await expect(service.polish('store', { answer })).resolves.toEqual({ answer: polished });
    expect(requests[0]).toMatchObject({ purpose: 'rewrite_reply', tier: 'writer' });
    expect(JSON.parse(requests[0]!.input)).toEqual({ question: null, draft: answer });
  });

  it('refuses a polished text that adds a price or a link', async () => {
    const { service, requests } = fixture({ answer: 'x' });
    await service.polish('store', { answer: 'ঢাকায় ডেলিভারি ৬০ টাকা।' });
    const check = requests[0]!.output;
    expect(check.safeParse({ answer: 'ঢাকায় ডেলিভারি ৬০ টাকা, ৩০০ টাকার উপরে ফ্রি।' }).success).toBe(
      false,
    );
    expect(check.safeParse({ answer: 'Delivery 60 tk, see https://x.example' }).success).toBe(
      false,
    );
    expect(check.safeParse({ answer: 'ঢাকায় ডেলিভারি চার্জ ৬০ টাকা।' }).success).toBe(true);
  });

  it('says AI could not help when the model fails', async () => {
    const { service } = fixture(undefined);
    await expect(service.polish('store', { answer: 'Showroom ache' })).rejects.toMatchObject({
      code: 'KNOWLEDGE_ASSIST_UNAVAILABLE',
    });
  });
});

describe('KnowledgeAssistService suggestKeywords', () => {
  it('returns lower case words without repeats, numbers or more than six', async () => {
    const { service, requests } = fixture({
      keywords: [
        'Showroom',
        'শোরুম',
        'showroom',
        'dokan kothay',
        'address',
        'location 12',
        'map',
        'where',
      ],
    });
    await expect(
      service.suggestKeywords('store', { question: 'Showroom kothay?' }),
    ).resolves.toEqual({
      keywords: ['showroom', 'শোরুম', 'dokan kothay', 'address', 'map', 'where'],
    });
    expect(requests[0]).toMatchObject({ purpose: 'classify', tier: 'fast' });
  });

  it('says AI could not help when the model fails', async () => {
    const { service } = fixture(undefined);
    await expect(
      service.suggestKeywords('store', { question: 'কুরিয়ার চার্জ কত?' }),
    ).rejects.toMatchObject({ code: 'KNOWLEDGE_ASSIST_UNAVAILABLE' });
  });
});

describe('KnowledgeAssistService polish charge', () => {
  it('uses a free reply draft first and records the polish kind', async () => {
    const { service, consumed } = fixture({ answer: 'ঠিক আছে।' }, { freeDrafts: true });
    await service.polish('store', { answer: 'ঠিক আছে' });
    expect(consumed).toEqual([{ unit: 'ai_reply_draft', quantity: 1, reference: 'polish:run' }]);
  });

  it('charges the plan price in content credits when no free draft is left', async () => {
    const { service, consumed } = fixture({ answer: 'ঠিক আছে।' });
    await service.polish('store', { answer: 'ঠিক আছে' });
    expect(consumed).toEqual([{ unit: 'ai_content', quantity: 2, reference: 'polish:run' }]);
  });

  it('charges nothing when the plan makes drafts free', async () => {
    const { service, consumed } = fixture({ answer: 'ঠিক আছে।' }, { credits: 0 });
    await service.polish('store', { answer: 'ঠিক আছে' });
    expect(consumed).toEqual([]);
  });

  it('refuses before any model call when credits are short', async () => {
    const { service, requests } = fixture({ answer: 'x' }, { contentLeft: false });
    await expect(service.polish('store', { answer: 'ঠিক আছে' })).rejects.toMatchObject({
      code: 'KNOWLEDGE_ASSIST_CREDITS_UNAVAILABLE',
    });
    expect(requests).toEqual([]);
  });

  it('charges nothing when the model fails, and keywords are free', async () => {
    const failed = fixture(undefined);
    await expect(failed.service.polish('store', { answer: 'x' })).rejects.toBeDefined();
    expect(failed.consumed).toEqual([]);
    const keywords = fixture({ keywords: ['delivery'] });
    await keywords.service.suggestKeywords('store', { question: 'delivery koto?' });
    expect(keywords.consumed).toEqual([]);
  });
});
