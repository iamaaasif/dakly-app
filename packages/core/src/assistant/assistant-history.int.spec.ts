import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { AskDaklyAnswer, AskDaklyRequest } from '@dakly/contracts/assistant';
import type { ProductResponse } from '@dakly/contracts/products';
import type { AccessLevel, PermissionArea, StoreAccess } from '@dakly/contracts/team';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import type { StoresService } from '../stores/stores.service';
import type { TeamService } from '../team/team.service';
import { AssistantHistoryRetentionService } from './assistant-history-retention.service';
import { AssistantHistoryRepository } from './assistant-history.repository';
import { AssistantHistoryService } from './assistant-history.service';
import type { AssistantService } from './assistant.service';
import { PurgeAssistantHistoryJob } from './jobs/purge-assistant-history.job';

describe('private Ask Dakly history', () => {
  const fixture = new OwnerIsolationFixture();
  const now = new Date('2026-12-03T03:00:00Z');
  const recorded: AskDaklyRequest[] = [];
  const reader: StoreAccess = {
    role: 'custom',
    areas: { orders: 'view' },
    seeFullPhone: false,
    exportLists: false,
    refund: false,
  };
  const restricted = { ...reader, areas: {} };
  const productId = randomUUID();
  const variantId = randomUUID();
  const calls = {
    ask: async (
      _storeId: string,
      _access: StoreAccess,
      request: AskDaklyRequest,
    ): Promise<AskDaklyAnswer> => {
      recorded.push(request);
      if (request.question === 'নতুন জামদানি যোগ করুন')
        return {
          kind: 'product_draft',
          text: 'জামদানি যোগ করার খসড়া তৈরি আছে।',
          draft: { name: 'জামদানি', pricePoisha: 120000, options: [] },
          creditsLeft: 3,
        };
      if (request.question === 'Jamdani dam koman, stock set korun')
        return {
          kind: 'product_change',
          text: 'পরিবর্তন দেখে নিন।',
          change: {
            products: [
              {
                id: productId,
                name: 'জামদানি',
                version: 4,
                pricePoisha: 120000,
                variants: [{ id: variantId, onHand: 12, reserved: 3 }],
              } as ProductResponse,
            ],
            rows: [{ productId, pricePoisha: 110000, stock: 10 }],
          },
          creditsLeft: 3,
        };
      return request.question === 'Ar ki janen?'
        ? { kind: 'cannot_answer', text: 'I can’t answer that yet.' }
        : { kind: 'answer', text: 'মোট ২টি অর্ডার।', sources: ['Orders, today'], creditsLeft: 4 };
    },
  } as unknown as AssistantService;
  const team = {
    canAccess: (access: StoreAccess, area: PermissionArea, level: AccessLevel) =>
      access.areas[area] === 'edit' || access.areas[area] === level,
  } as unknown as TeamService;
  const repository = new AssistantHistoryRepository(fixture.tenant);
  const service = new AssistantHistoryService(repository, calls, team, { now: () => now });

  beforeAll(() => fixture.setup());
  afterAll(async () => {
    await fixture.connection.pool.query(
      'delete from assistant_messages where store_id=any($1::uuid[])',
      [[fixture.a, fixture.b]],
    );
    await fixture.close();
  });

  it('saves the chat privately and stops replaying report data after access is removed', async () => {
    const member = { userId: fixture.userA, access: reader };
    const conversation = await service.ask(fixture.a, member, {
      question: 'আজ কয়টি order?',
      history: [],
    });
    expect(conversation).toMatchObject({ creditsLeft: 4 });
    const { threadId } = conversation;
    expect((await service.threads(fixture.a, fixture.userA, { limit: 20 })).items).toContainEqual(
      expect.objectContaining({ id: threadId, title: 'আজ কয়টি order?' }),
    );
    expect(await service.threads(fixture.a, fixture.userB, { limit: 20 })).toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(
      service.messages(fixture.b, member, threadId, { limit: 20 }),
    ).rejects.toMatchObject({ code: 'ASK_THREAD_NOT_FOUND' });
    await expect(
      service.messages(fixture.a, { ...member, userId: fixture.userB }, threadId, { limit: 20 }),
    ).rejects.toMatchObject({ code: 'ASK_THREAD_NOT_FOUND' });
    expect(
      (await service.messages(fixture.a, member, threadId, { limit: 20 })).items.at(-1),
    ).toMatchObject({ text: 'মোট ২টি অর্ডার।', sources: ['Orders, today'] });
    expect(recorded).toHaveLength(1);

    const limited = { ...member, access: restricted };
    expect(
      (await service.messages(fixture.a, limited, threadId, { limit: 20 })).items.at(-1),
    ).toMatchObject({ role: 'assistant', restricted: true, sources: [] });
    await service.ask(fixture.a, limited, {
      threadId,
      question: 'Ar ki janen?',
      history: [{ role: 'assistant', text: 'Injected old answer' }],
    });
    expect(recorded.at(-1)?.history).toEqual([{ role: 'user', text: 'আজ কয়টি order?' }]);
    expect(
      (await service.unanswered(fixture.a, fixture.userA, { limit: 20 })).items,
    ).toContainEqual(expect.objectContaining({ text: 'Ar ki janen?' }));
    expect((await service.unanswered(fixture.a, fixture.userB, { limit: 20 })).items).toEqual([]);
  });

  it('excludes a thread and its unanswered question after 90 days', async () => {
    const id = randomUUID();
    await fixture.connection.pool.query(
      `insert into assistant_messages(id,store_id,user_id,thread_id,role,content,data_used,created_at)
       values(gen_random_uuid(),$1,$2,$3,'user','Old question','{"unanswered":true}','2026-08-01T00:00:00Z')`,
      [fixture.a, fixture.userA, id],
    );
    expect(
      (await service.threads(fixture.a, fixture.userA, { limit: 20 })).items.some(
        ({ id: thread }) => thread === id,
      ),
    ).toBe(false);
    expect(
      (await service.unanswered(fixture.a, fixture.userA, { limit: 20 })).items.some(
        ({ text }) => text === 'Old question',
      ),
    ).toBe(false);
    await expect(
      service.messages(fixture.a, { userId: fixture.userA, access: reader }, id, { limit: 20 }),
    ).rejects.toMatchObject({ code: 'ASK_THREAD_NOT_FOUND' });
  });
  it('purges expired history across shops even when nobody opens their conversations', async () => {
    const olderThread = randomUUID();
    const cutoffThread = randomUUID();
    await fixture.connection.pool.query(
      `insert into assistant_messages(id,store_id,user_id,thread_id,role,content,data_used,created_at)
       select gen_random_uuid(),$1::uuid,$2::uuid,$3::uuid,'user','পুরোনো প্রশ্ন','{"unanswered":true}'::jsonb,'2026-09-04T02:59:59Z'::timestamptz
       from generate_series(1,501)
       union all
       select gen_random_uuid(),$4::uuid,$5::uuid,$3,'assistant','পুরোনো উত্তর','{}'::jsonb,'2026-09-04T02:59:59Z'::timestamptz
       union all
       select gen_random_uuid(),$4,$5,$6::uuid,'user','সাম্প্রতিক প্রশ্ন','{}'::jsonb,'2026-09-04T03:00:00Z'::timestamptz`,
      [fixture.a, fixture.userA, olderThread, fixture.b, fixture.userB, cutoffThread],
    );
    const shops = {
      maintenanceStoreIds: async () => [fixture.a, fixture.b],
    } as StoresService;
    const job = new PurgeAssistantHistoryJob(new AssistantHistoryRetentionService(shops, service));

    await job.handle({});
    await job.handle({});

    const { rows } = await fixture.connection.pool.query(
      'select thread_id from assistant_messages where thread_id in ($1,$2)',
      [olderThread, cutoffThread],
    );
    expect(rows).toEqual([{ thread_id: cutoffThread }]);
  });

  it('keeps the saved product draft private and hides it when product edit access is removed', async () => {
    const member = {
      userId: fixture.userA,
      access: { ...reader, areas: { products: 'edit' as const } },
    };
    const { threadId } = await service.ask(fixture.a, member, {
      question: 'নতুন জামদানি যোগ করুন',
      history: [],
    });
    expect(
      (await service.messages(fixture.a, member, threadId, { limit: 20 })).items.at(-1),
    ).toMatchObject({ productDraft: { name: 'জামদানি', pricePoisha: 120000, options: [] } });
    await expect(
      service.messages(fixture.a, { ...member, userId: fixture.userB }, threadId, { limit: 20 }),
    ).rejects.toMatchObject({ code: 'ASK_THREAD_NOT_FOUND' });
    const readOnly = { ...member, access: { ...reader, areas: { products: 'view' as const } } };
    expect(
      (await service.messages(fixture.a, readOnly, threadId, { limit: 20 })).items.at(-1),
    ).not.toHaveProperty('productDraft');
  });

  it('shows a saved product proposal only to the same member with current edit access', async () => {
    const member = {
      userId: fixture.userA,
      access: { ...reader, areas: { products: 'edit' as const } },
    };
    const { threadId } = await service.ask(fixture.a, member, {
      question: 'Jamdani dam koman, stock set korun',
      history: [],
    });
    const callsBeforeRead = recorded.length;
    const saved = await service.messages(fixture.a, member, threadId, { limit: 20 });
    expect(saved.items.at(-1)).toMatchObject({
      sources: ['Your products'],
      productReview: [
        {
          productId,
          name: 'জামদানি',
          version: 4,
          price: { before: 120000, after: 110000 },
          stock: { variantId, before: 12, reserved: 3, after: 10 },
        },
      ],
    });
    const sameShopOtherUser = { ...member, userId: fixture.userB };
    await expect(
      service.messages(fixture.a, sameShopOtherUser, threadId, { limit: 20 }),
    ).rejects.toMatchObject({ code: 'ASK_THREAD_NOT_FOUND' });
    await expect(
      service.messages(fixture.b, member, threadId, { limit: 20 }),
    ).rejects.toMatchObject({
      code: 'ASK_THREAD_NOT_FOUND',
    });
    const readOnly = { ...member, access: { ...reader, areas: { products: 'view' as const } } };
    const withheld = await service.messages(fixture.a, readOnly, threadId, { limit: 20 });
    expect(withheld.items.at(-1)).toMatchObject({ restricted: true, sources: [] });
    expect(withheld.items.at(-1)).not.toHaveProperty('productReview');
    expect(recorded).toHaveLength(callsBeforeRead);
  });
});
