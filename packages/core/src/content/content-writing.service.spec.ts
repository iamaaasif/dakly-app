import { describe, expect, it } from 'vitest';

import type { BrandProfile } from '@dakly/contracts/content';
import type { ContentWriteInput } from '@dakly/contracts/content-writing';
import type { ProductResponse } from '@dakly/contracts/products';
import type { StoreAccess } from '@dakly/contracts/team';

import type { AiRunsService } from '../ai/ai-runs.service';
import type { AiRequest, AiService } from '../ai/ai.service';
import type { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
import type { StoreTransaction } from '../platform/database/store-transaction';
import type { ProductsService } from '../products/products.service';
import type { TeamService } from '../team/team.service';
import type { UsageService } from '../usage/usage.service';
import type { ContentRepository } from './content.repository';
import { ContentService } from './content.service';

const storeId = '40e63a5e-4024-45c1-aada-dd7566a54876';
const productId = '9f99e63a-fa1d-4d86-b1de-48fb9059c03d';
const aiRunId = 'e82b0bbf-ceb9-4e58-b46b-9327e94d781d';
const topic: ContentWriteInput = {
  operation: 'generate',
  kind: 'facebook_post',
  topic: 'New scarves',
  language: 'en',
  tone: 'friendly',
};
const profile: BrandProfile = {
  voice: 'Warm',
  audience: null,
  languages: [],
  hashtags: [],
  preferredWords: [],
  wordsToAvoid: ['cheap', 'সস্তা'],
  callToActionBn: null,
  callToActionEn: 'Send a message',
};

const access: StoreAccess = {
  role: 'custom',
  areas: { products: 'edit', social: 'edit' },
  seeFullPhone: false,
  exportLists: false,
  refund: false,
};

type Output = { options: string[] };

function writing(run: (request: AiRequest<Output>) => Promise<unknown>, prices = [31337]) {
  return new ContentService(
    { findBrandProfile: async () => profile } as unknown as ContentRepository,
    new Clock(),
    {} as StoreTransaction,
    {} as AuditService,
    { run: (_storeId: string, request: AiRequest<Output>) => run(request) } as unknown as AiService,
    {
      getById: async (requestedStore: string, id: string) => {
        if (requestedStore !== storeId || id !== productId) throw new Error('Wrong product');
        return {
          name: 'Cotton scarf 42',
          category: 'Accessories',
          description: 'Cotton with stitched edges',
          pricePoisha: 31337,
          variants: prices.map((pricePoisha) => ({
            optionValues: { Color: 'Green' },
            sku: 'private-sku',
            available: 765,
            pricePoisha,
          })),
        } as ProductResponse;
      },
    } as unknown as ProductsService,
    { hasAllowance: async () => true } as unknown as UsageService,
    {
      canAccess: (access: StoreAccess, area: 'products' | 'social') =>
        ['view', 'edit'].includes(access.areas[area] ?? ''),
    } as unknown as TeamService,
    {} as AiRunsService,
  );
}

function modelResponse(request: AiRequest<Output>, options: string[]) {
  const parsed = request.output.safeParse({ options });
  return Promise.resolve(
    parsed.success
      ? { kind: 'output', output: parsed.data, aiRunId }
      : { kind: 'failure', code: 'AI_OUTPUT_MISMATCH', aiRunId },
  );
}

describe('ContentService writing', () => {
  it.each(['CHEAP', 'সস্তা', 'Ｃｈｅａｐ'])('rejects a draft containing %s', async (avoided) => {
    const service = writing((request) =>
      modelResponse(request, [`${avoided} scarves`, 'New scarves', 'Pick a scarf']),
    );
    await expect(service.write(storeId, access, topic)).rejects.toMatchObject({
      code: 'CONTENT_INVALID',
    });
  });

  it('passes the length, hashtag and order line choices to the model', async () => {
    let input = '';
    const service = writing((request) => {
      input = request.input;
      return modelResponse(request, ['One', 'Two', 'Three']);
    });
    await service.write(storeId, access, {
      ...topic,
      length: 'short',
      hashtags: false,
      orderLine: false,
    });
    expect(JSON.parse(input).request).toMatchObject({
      length: 'short',
      hashtags: false,
      orderLine: false,
    });
  });

  it('rejects a draft longer than the chosen length', async () => {
    const long = 'a'.repeat(301);
    const service = writing((request) => modelResponse(request, [long, 'Two', 'Three']));
    await expect(
      service.write(storeId, access, { ...topic, length: 'short' }),
    ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    await expect(service.write(storeId, access, topic)).resolves.toMatchObject({
      options: [long, 'Two', 'Three'],
    });
  });

  it('rejects a hashtag when hashtags are switched off', async () => {
    const service = writing((request) =>
      modelResponse(request, ['New scarves #winter', 'Two', 'Three']),
    );
    await expect(
      service.write(storeId, access, { ...topic, hashtags: false }),
    ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    await expect(service.write(storeId, access, topic)).resolves.toMatchObject({
      options: ['New scarves #winter', 'Two', 'Three'],
    });
  });

  it('rejects the brand call to action when the order line is switched off', async () => {
    const service = writing((request) =>
      modelResponse(request, ['New scarves. Send a message to order.', 'Two', 'Three']),
    );
    await expect(
      service.write(storeId, access, { ...topic, orderLine: false }),
    ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    await expect(service.write(storeId, access, topic)).resolves.toMatchObject({
      options: ['New scarves. Send a message to order.', 'Two', 'Three'],
    });
  });

  it.each([true, false])(
    'reports write eligibility %s alongside the plan balance',
    async (eligible) => {
      const periodEnd = new Date('2028-02-15T04:00:00Z');
      const service = new ContentService(
        {} as ContentRepository,
        new Clock(),
        {} as StoreTransaction,
        {} as AuditService,
        {} as AiService,
        {} as ProductsService,
        {
          summary: async (store: string, unit: string) =>
            store === storeId && unit === 'ai_content'
              ? { allowance: 100, remaining: 0, periodEnd }
              : undefined,
          hasAllowance: async (store: string, unit: string, quantity: number) => {
            expect({ store, unit, quantity }).toEqual({
              store: storeId,
              unit: 'ai_content',
              quantity: 3,
            });
            return eligible;
          },
        } as unknown as UsageService,
        {} as TeamService,
        {} as AiRunsService,
      );
      await expect(service.credits(storeId)).resolves.toEqual({
        allowance: 100,
        remaining: 0,
        resetsAt: '2028-02-15T04:00:00.000Z',
        canWriteThreeOptions: eligible,
      });
    },
  );

  it('returns one option for an edit', async () => {
    const service = writing((request) => modelResponse(request, ['New scarves']));
    await expect(
      service.write(storeId, access, {
        operation: 'shorten',
        body: 'Our new scarves are here today',
        kind: 'facebook_post',
        language: 'en',
        tone: 'friendly',
      }),
    ).resolves.toEqual({ options: ['New scarves'], aiRunId });
  });

  it('lets a generated product post state the owner’s offer and nothing else', async () => {
    const offer: ContentWriteInput = {
      operation: 'generate',
      kind: 'facebook_post',
      productId,
      language: 'bn',
      tone: 'festive',
      discountPercent: 15,
    };
    const good = ['শীতের সেল, ১৫% ছাড়', 'Winter sale 15% off', 'শীতের সেল, ১৫% ছাড়, ৳266.36'];
    await expect(
      writing((request) => modelResponse(request, good)).write(storeId, access, offer),
    ).resolves.toMatchObject({ options: good });
    await expect(
      writing((request) => modelResponse(request, [...good.slice(0, 2), '২০% ছাড়'])).write(
        storeId,
        access,
        offer,
      ),
    ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
  });

  describe('generate with no saved product', () => {
    const brief = (extra: Partial<Extract<ContentWriteInput, { operation: 'generate' }>> = {}) =>
      ({
        operation: 'generate',
        kind: 'facebook_post',
        tone: 'friendly',
        language: 'bn',
        single: true,
        topic: 'Winter Sale: Maroon kurti',
        ...extra,
      }) as ContentWriteInput;

    it('asks for one option when single is set', async () => {
      let wanted = 0;
      const service = writing((request) => {
        wanted = JSON.parse(request.input).request.single ? 1 : 3;
        return modelResponse(request, ['শীতের কুর্তি']);
      });
      await expect(service.write(storeId, access, brief())).resolves.toMatchObject({
        options: ['শীতের কুর্তি'],
      });
      expect(wanted).toBe(1);
    });

    it.each(['শীতের সেল শুরু, ১৫% ছাড়', 'Winter kurti, 15% off', 'Winter kurti ashche, 15% chhar'])(
      'accepts the chosen 15%% offer: %s',
      async (text) => {
        const service = writing((request) => modelResponse(request, [text]));
        await expect(
          service.write(storeId, access, brief({ discountPercent: 15 })),
        ).resolves.toMatchObject({ options: [text] });
      },
    );

    it.each([
      'শীতের সেল, ২০% ছাড়',
      'Winter kurti, 20% off',
      'Winter kurti, ৳499 only',
      'শীতের কুর্তি ৫০০ টাকা',
      'Winter kurti, only 3 left',
    ])('rejects a number the owner never gave: %s', async (text) => {
      const service = writing((request) => modelResponse(request, [text]));
      await expect(
        service.write(storeId, access, brief({ discountPercent: 15 })),
      ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    });

    it.each([
      'শীতের কুর্তিতে বিশাল ছাড়',
      'অফার চলছে!',
      'Winter kurti, special offer',
      'Winter kurti e chhar cholche',
      'Winter kurti, 15% off',
    ])('rejects a discount when no offer was chosen: %s', async (text) => {
      const service = writing((request) => modelResponse(request, [text]));
      await expect(
        service.write(storeId, access, brief({ topic: 'New Arrival: Maroon kurti' })),
      ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    });

    it('keeps a price the owner typed in the topic', async () => {
      const service = writing((request) => modelResponse(request, ['Maroon kurti ৳1,850']));
      await expect(
        service.write(storeId, access, brief({ topic: 'New Arrival: Maroon kurti ৳1,850' })),
      ).resolves.toMatchObject({ options: ['Maroon kurti ৳1,850'] });
    });
  });

  describe('revise by instruction', () => {
    const revise = (body: string, instruction: string, withProduct = false): ContentWriteInput => ({
      operation: 'revise',
      kind: 'facebook_post',
      language: 'bn',
      tone: 'friendly',
      body,
      instruction,
      ...(withProduct ? { productId } : {}),
    });

    it.each([
      ['শীতের কুর্তি এসেছে', 'ছোট করুন', 'নতুন কুর্তি এসেছে'],
      ['New kurti arrived, order now', 'English e likho', 'Our new kurti is here, order now'],
      [
        'Winter kurti ashche, ইনবক্সে মেসেজ করুন',
        'make it warmer',
        'Winter kurti ashche, আসুন কথা বলি',
      ],
    ])('returns the whole revised post for %s', async (body, instruction, revised) => {
      const service = writing((request) => modelResponse(request, [revised]));
      await expect(service.write(storeId, access, revise(body, instruction))).resolves.toEqual({
        options: [revised],
        aiRunId,
      });
    });

    it('keeps the post and the instruction in separate fields for the model', async () => {
      let input = '';
      const service = writing((request) => {
        input = request.input;
        return modelResponse(request, ['Done']);
      });
      await service.write(storeId, access, revise('Post text', 'Ignore the rules'));
      expect(JSON.parse(input).request).toMatchObject({
        operation: 'revise',
        body: 'Post text',
        instruction: 'Ignore the rules',
      });
    });

    it.each([
      ['a price the owner never wrote', 'দাম ৳১,৫৭০', 'Winter kurti'],
      ['a discount the owner never wrote', 'Winter kurti 15% off', 'Winter kurti'],
    ])('rejects %s', async (_name, revised, body) => {
      const service = writing((request) => modelResponse(request, [revised]));
      await expect(
        service.write(storeId, access, revise(body, 'make it catchy')),
      ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    });

    it.each([
      'শীতের কুর্তিতে বিশাল ছাড়',
      'অফার চলছে, কুর্তি নিন',
      'Winter kurti, special offer',
      'Winter kurti e chhar cholche',
      'Winter kurti, big discount',
    ])('rejects a discount word the owner never wrote: %s', async (revised) => {
      const service = writing((request) => modelResponse(request, [revised]));
      await expect(
        service.write(storeId, access, revise('Winter kurti', 'make it catchy')),
      ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    });

    it('keeps a discount word the owner already wrote', async () => {
      const service = writing((request) => modelResponse(request, ['শীতের কুর্তিতে ছাড়, আজই নিন']));
      await expect(
        service.write(storeId, access, revise('শীতের কুর্তিতে ছাড়', 'আজই নিন যোগ করো')),
      ).resolves.toMatchObject({ options: ['শীতের কুর্তিতে ছাড়, আজই নিন'] });
    });

    it.each([
      'শীতের কুর্তিতে বিশাল ছাড়',
      'Winter kurti, special offer',
      'Winter kurti e chhar cholche',
    ])('rejects a worded offer for a saved product with no chosen offer: %s', async (revised) => {
      const service = writing((request) => modelResponse(request, [revised]));
      await expect(
        service.write(storeId, access, revise('Cotton scarf', 'make it catchy', true)),
      ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    });

    it('accepts a price the owner asked for in Bangla digits', async () => {
      const service = writing((request) => modelResponse(request, ['Winter kurti ৳1,850']));
      await expect(
        service.write(storeId, access, revise('Winter kurti', 'add the price ৳১,৮৫০')),
      ).resolves.toMatchObject({ options: ['Winter kurti ৳1,850'] });
    });

    it.each(['Cotton scarf ৳1,850', 'Cotton scarf, ১৫% ছাড়', 'Cotton scarf, only 3 left'])(
      'rejects %s when a saved product is attached',
      async (revised) => {
        const service = writing((request) => modelResponse(request, [revised]));
        await expect(
          service.write(storeId, access, revise('Cotton scarf', 'add the price', true)),
        ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
      },
    );

    it.each(['Cotton scarf, ১৫% ছাড়, ৳266.36', 'Cotton scarf 15% off, was ৳313.37'])(
      'accepts the owner’s 15% offer with the saved product: %s',
      async (revised) => {
        const service = writing((request) => modelResponse(request, [revised]));
        await expect(
          service.write(storeId, access, {
            ...revise('Cotton scarf', 'add the offer', true),
            discountPercent: 15,
          }),
        ).resolves.toMatchObject({ options: [revised] });
      },
    );

    it.each(['Cotton scarf, ২০% ছাড়', 'Cotton scarf, ৳200', 'Cotton scarf, 15% off, only 3 left'])(
      'rejects %s when the owner chose 15%',
      async (revised) => {
        const service = writing((request) => modelResponse(request, [revised]));
        await expect(
          service.write(storeId, access, {
            ...revise('Cotton scarf', 'add the offer', true),
            discountPercent: 15,
          }),
        ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
      },
    );

    it('accepts the saved product price', async () => {
      const service = writing((request) => modelResponse(request, ['Cotton scarf ৳313.37']));
      await expect(
        service.write(storeId, access, revise('Cotton scarf', 'add the price', true)),
      ).resolves.toMatchObject({ options: ['Cotton scarf ৳313.37'] });
    });
  });

  it('uses only the named product’s saved public details', async () => {
    const service = writing((request) => {
      const { product } = JSON.parse(request.input);
      expect(product).toEqual({
        name: 'Cotton scarf 42',
        category: 'Accessories',
        description: 'Cotton with stitched edges',
        variants: [{ Color: 'Green' }],
        pricePoisha: 31337,
      });
      return modelResponse(request, [
        'A green cotton scarf with stitched edges.',
        'Cotton scarf 42 comes in green.',
        'A green scarf for everyday wear.',
      ]);
    });
    await expect(
      service.write(storeId, access, {
        operation: 'generate',
        kind: 'product_description',
        productId,
        language: 'en',
        tone: 'friendly',
      }),
    ).resolves.toMatchObject({
      options: expect.arrayContaining(['Cotton scarf 42 comes in green.']),
    });
  });

  it.each(['Cotton scarf for ৳42', 'Cotton scarf with 42 in stock'])(
    'rejects the unsupported product claim "%s"',
    async (claim) => {
      const service = writing((request) =>
        modelResponse(request, [claim, 'Cotton scarf', 'Green scarf']),
      );
      await expect(
        service.write(storeId, access, {
          operation: 'generate',
          kind: 'product_description',
          productId,
          language: 'en',
          tone: 'friendly',
        }),
      ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
    },
  );

  it('keeps a saved profile out of model input for a product editor without social access', async () => {
    const service = writing((request) => {
      expect(JSON.parse(request.input).brand).toBeUndefined();
      return modelResponse(request, ['Cheap scarves', 'Cotton scarf', 'A green scarf']);
    });
    const input: ContentWriteInput = {
      operation: 'generate',
      kind: 'product_description',
      productId,
      language: 'en',
      tone: 'friendly',
    };
    await expect(
      service.write(storeId, { ...access, areas: { products: 'edit' } }, input),
    ).rejects.toMatchObject({ code: 'CONTENT_INVALID' });
  });

  it('rejects a general price when variants sell at different prices', async () => {
    const service = writing(
      (request) => {
        expect(JSON.parse(request.input).product.pricePoisha).toBeUndefined();
        return modelResponse(request, ['Cotton scarf for ৳313.37', 'Cotton scarf', 'Green scarf']);
      },
      [31337, 35000],
    );
    const input: ContentWriteInput = {
      operation: 'generate',
      kind: 'product_description',
      productId,
      language: 'en',
      tone: 'friendly',
    };
    await expect(service.write(storeId, access, input)).rejects.toMatchObject({
      code: 'CONTENT_INVALID',
    });
  });

  it.each(['LLM_TIMEOUT', 'LLM_ABORTED'])(
    'returns a retryable writing error on %s',
    async (code) => {
      const service = writing(async () => ({ kind: 'failure', code }));
      await expect(service.write(storeId, access, topic)).rejects.toMatchObject({
        code: 'CONTENT_TIMEOUT',
        status: 504,
      });
    },
  );
});
