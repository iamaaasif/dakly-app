import 'reflect-metadata';
import { randomInt, randomUUID } from 'node:crypto';

import { type INestApplicationContext, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { DatabaseModule } from '../platform/database/database.module';
import { UsageModule } from './usage.module';
import { UsageService } from './usage.service';

class TestModule {}
Module({ imports: [DatabaseModule, UsageModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [];
const userIds: string[] = [];
const planIds: string[] = [];
let app: INestApplicationContext;
let service: UsageService;

async function member(storeId: string, role: string) {
  const userId = randomUUID();
  userIds.push(userId);
  await admin.pool.query(
    'insert into users(id,name,phone,phone_verified_at) values($1,$2,$3,now())',
    [userId, 'রিনা', `018${randomInt(10000000, 99999999)}`],
  );
  await admin.pool.query(
    "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,$3,'active')",
    [storeId, userId, role],
  );
  return userId;
}

async function shop(aiCredits: number, extraLimits: Record<string, number> = {}) {
  const storeId = randomUUID();
  const planId = randomUUID();
  storeIds.push(storeId);
  planIds.push(planId);
  await admin.pool.query('insert into stores(id,name) values($1,$2)', [storeId, 'রিনার দোকান']);
  await admin.pool.query(
    "insert into plans(id,code,name,monthly_price_poisha,yearly_price_poisha,limits,is_public) values($1::uuid,$1::text,'Usage fixture',0,0,$2,false)",
    [planId, { ai_credits: aiCredits, ...extraLimits }],
  );
  await admin.pool.query(
    "insert into subscriptions(id,store_id,plan_id,status,current_period_price_poisha,current_period_start,current_period_end) values(gen_random_uuid(),$1,$2,'active',0,'2026-11-16T04:00:00Z','2026-12-16T04:00:00Z')",
    [storeId, planId],
  );
  const [owner, manager] = [await member(storeId, 'owner'), await member(storeId, 'admin')];
  await member(storeId, 'marketer');
  return { storeId, recipients: [owner, manager].sort() };
}

async function startNextPeriod(storeId: string) {
  await admin.pool.query(
    "update subscriptions set current_period_start=current_period_end, current_period_end=current_period_end + interval '1 month' where store_id=$1",
    [storeId],
  );
}

async function notices(storeId: string, percent: number) {
  const result = await admin.pool.query<{ user_id: string; dedupe_key: string }>(
    'select user_id, dedupe_key from notifications where store_id=$1 and dedupe_key like $2 order by dedupe_key, user_id',
    [storeId, `usage-${percent}:%`],
  );
  return result.rows;
}

async function usedInStore(storeId: string) {
  const result = await admin.pool.query<{ count: number; total: number }>(
    'select count(*)::int as count, coalesce(sum(quantity),0)::int as total from usage_events where store_id=$1',
    [storeId],
  );
  return result.rows[0];
}

async function grantCredits(storeId: string, credits: number) {
  await admin.pool.query(
    "insert into ai_credit_ledger(id,store_id,revision,kind,quantity_delta,balance_after,idempotency_key) values(gen_random_uuid(),$1,1,'grant',$2,$2,$3)",
    [storeId, credits, `test-grant:${randomUUID()}`],
  );
}

async function ledgerBalance(storeId: string) {
  const result = await admin.pool.query<{ balance: number; spends: number }>(
    "select coalesce((array_agg(balance_after order by revision desc))[1],0)::int as balance, count(*) filter (where kind='spend')::int as spends from ai_credit_ledger where store_id=$1",
    [storeId],
  );
  return result.rows[0];
}

// One Ask Dakly answer takes 2 credits.
const ask = (reference: string, quantity = 1) => ({
  unit: 'ai_ask' as const,
  quantity,
  reference,
});

describe('UsageService.consume', () => {
  beforeAll(async () => {
    app = await NestFactory.createApplicationContext(TestModule, { logger: false });
    service = app.get(UsageService);
  });
  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      for (const table of [
        'ai_credit_ledger',
        'usage_events',
        'notifications',
        'outbox_events',
        'subscriptions',
        'memberships',
      ])
        await admin.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [storeIds]);
      await admin.pool.query('delete from stores where id=any($1::uuid[])', [storeIds]);
      await admin.pool.query('delete from plans where id=any($1::uuid[])', [planIds]);
      await admin.pool.query('delete from users where id=any($1::uuid[])', [userIds]);
      await admin.pool.end();
    }
  });

  it('lets exactly one of two parallel consumes take the last unit', async () => {
    const { storeId } = await shop(6);
    await service.consume(storeId, ask(randomUUID(), 2));
    const results = await Promise.allSettled([
      service.consume(storeId, ask(randomUUID())),
      service.consume(storeId, ask(randomUUID())),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const [rejected] = results.filter((result) => result.status === 'rejected');
    expect(rejected?.reason).toMatchObject({ code: 'USAGE_ALLOWANCE_EXCEEDED', status: 409 });
    expect(await usedInStore(storeId)).toEqual({ count: 2, total: 3 });
  });

  it('charges a repeated reference once and returns the first result', async () => {
    const { storeId } = await shop(2);
    const first = await service.consume(storeId, ask('ai-run-7'));
    const second = await service.consume(storeId, ask('ai-run-7'));
    expect(second).toEqual(first);
    expect(first).toMatchObject({ unit: 'ai_ask', quantity: 1, source: 'allowance' });
    expect(await usedInStore(storeId)).toEqual({ count: 1, total: 1 });
  });

  it('refuses a consume over the allowance and writes nothing', async () => {
    const { storeId } = await shop(10);
    await expect(service.consume(storeId, ask(randomUUID(), 6))).rejects.toMatchObject({
      code: 'USAGE_ALLOWANCE_EXCEEDED',
    });
    expect(await usedInStore(storeId)).toEqual({ count: 0, total: 0 });
  });

  it('starts a new period at zero', async () => {
    const { storeId } = await shop(4);
    await service.consume(storeId, ask(randomUUID(), 2));
    await expect(service.consume(storeId, ask(randomUUID()))).rejects.toMatchObject({
      code: 'USAGE_ALLOWANCE_EXCEEDED',
    });
    await startNextPeriod(storeId);
    expect(await service.consume(storeId, ask(randomUUID(), 2))).toMatchObject({
      periodStart: '2026-12-16',
    });
  });

  it('sends the 80% notice to billing viewers once per period and again in the next', async () => {
    const { storeId, recipients } = await shop(20);
    await service.consume(storeId, ask(randomUUID(), 7));
    expect(await notices(storeId, 80)).toEqual([]);
    await service.consume(storeId, ask(randomUUID()));
    await service.consume(storeId, ask(randomUUID()));
    const firstPeriod = recipients.map((userId) => ({
      user_id: userId,
      dedupe_key: 'usage-80:ai_credits:2026-11-16',
    }));
    expect(await notices(storeId, 80)).toEqual(firstPeriod);
    expect(await notices(storeId, 100)).toEqual([]);

    await startNextPeriod(storeId);
    await service.consume(storeId, ask(randomUUID(), 9));
    expect(await notices(storeId, 80)).toEqual([
      ...firstPeriod,
      ...recipients.map((userId) => ({
        user_id: userId,
        dedupe_key: 'usage-80:ai_credits:2026-12-16',
      })),
    ]);
  });

  it('sends the 100% notice once when the allowance is used up', async () => {
    const { storeId, recipients } = await shop(20);
    await service.consume(storeId, ask(randomUUID(), 9));
    await service.consume(storeId, ask(randomUUID()));
    await expect(service.consume(storeId, ask(randomUUID()))).rejects.toMatchObject({
      code: 'USAGE_ALLOWANCE_EXCEEDED',
    });
    expect(await notices(storeId, 100)).toEqual(
      recipients.map((userId) => ({
        user_id: userId,
        dedupe_key: 'usage-100:ai_credits:2026-11-16',
      })),
    );
  });

  it('draws every unit from the one plan credit pool', async () => {
    const { storeId } = await shop(7);
    await service.consume(storeId, { unit: 'ai_content', quantity: 1, reference: 'draft-1' });
    await expect(
      service.consume(storeId, { unit: 'ai_content', quantity: 1, reference: 'draft-2' }),
    ).rejects.toMatchObject({ code: 'USAGE_ALLOWANCE_EXCEEDED' });
    expect(await service.consume(storeId, ask('ask-1'))).toMatchObject({ source: 'allowance' });
    await expect(
      service.consume(storeId, { unit: 'ai_conversation', quantity: 1, reference: 'chat-1' }),
    ).rejects.toMatchObject({ code: 'USAGE_ALLOWANCE_EXCEEDED' });
  });

  it('summarises the allowance, what is left and when the period ends', async () => {
    const { storeId } = await shop(10);
    await service.consume(storeId, ask('draft-1', 2));
    expect(await service.summary(storeId, 'ai_ask')).toEqual({
      allowance: 5,
      remaining: 3,
      periodEnd: new Date('2026-12-16T04:00:00Z'),
    });
  });

  it('checks the current period allowance without spending a unit', async () => {
    const { storeId } = await shop(2);
    const another = await shop(0);
    expect(await service.hasAllowance(storeId, 'ai_ask', 1)).toBe(true);
    expect(await service.hasAllowance(storeId, 'ai_ask', 2)).toBe(false);
    expect(await service.hasAllowance(storeId, 'ai_conversation', 2)).toBe(true);
    expect(await service.hasAllowance(storeId, 'ai_conversation', 3)).toBe(false);
    expect(await service.hasAllowance(another.storeId, 'ai_ask', 1)).toBe(false);
    expect(await usedInStore(storeId)).toEqual({ count: 0, total: 0 });

    await service.consume(storeId, ask('limit'));
    expect(await service.hasAllowance(storeId, 'ai_ask', 1)).toBe(false);
    expect(await service.hasAllowance(storeId, 'ai_conversation', 1)).toBe(false);
    await startNextPeriod(storeId);
    expect(await service.hasAllowance(storeId, 'ai_ask', 1)).toBe(true);
  });

  it('splits the period credits by what they were spent on', async () => {
    const { storeId } = await shop(20);
    const chat = (reference: string) => ({
      unit: 'ai_conversation' as const,
      quantity: 1,
      reference,
    });
    for (const reference of [
      'ai-window:c1:2026-11-20T04:00:00Z',
      'ai-window:c2:2026-11-21T04:00:00Z',
      'photo:m1:0',
      'voice:m2:0',
      'ad:ad1',
      'media:old:0',
    ])
      await service.consume(storeId, chat(reference));
    await service.consume(storeId, ask('ask-1'));
    await service.consume(storeId, { unit: 'ai_content', quantity: 1, reference: 'polish:run-1' });

    const usage = await service.aiUsage(storeId);

    expect(usage.aiCredits).toMatchObject({ planAllowance: 20, fromPlan: 7 });
    expect(Object.fromEntries(usage.breakdown.map(({ type, used }) => [type, used]))).toEqual({
      chat_reply: 2,
      photo: 1,
      voice: 1,
      ad_photo: 1,
      content: 0,
      answer_polish: 1,
      // The unmatched chat reference and the Ask Dakly answer both fall under Other.
      other: 2,
    });
    expect(usage.periodStart).toBe('2026-11-16T00:00:00.000Z');
  });

  describe('purchased credits', () => {
    it('spends purchased credits at the unit weight once the plan allowance is used up', async () => {
      const { storeId } = await shop(4);
      await grantCredits(storeId, 10);
      await service.consume(storeId, ask('plan-1', 2));
      expect(await ledgerBalance(storeId)).toEqual({ balance: 10, spends: 0 });

      const event = await service.consume(storeId, ask('extra-1'));

      expect(event).toMatchObject({ unit: 'ai_ask', quantity: 1, source: 'top_up' });
      // One Ask Dakly answer takes 2 credits.
      expect(await ledgerBalance(storeId)).toEqual({ balance: 8, spends: 1 });
    });

    it('takes the plan part first and charges only the rest to purchased credits', async () => {
      const { storeId } = await shop(6);
      await grantCredits(storeId, 10);
      await service.consume(storeId, ask('plan-1', 2));

      await service.consume(storeId, ask('split-1', 3));

      // One unit left in the plan, two units at 2 credits each from the purchase.
      expect(await ledgerBalance(storeId)).toEqual({ balance: 6, spends: 1 });
    });

    it('charges purchased credits only for the part the plan credits cannot pay', async () => {
      const { storeId } = await shop(3);
      await grantCredits(storeId, 10);

      const event = await service.consume(storeId, {
        unit: 'ai_content',
        quantity: 1,
        reference: 'draft-1',
      });

      // The draft takes 5 credits: 3 left in the plan and 2 from the purchase.
      expect(event).toMatchObject({ source: 'top_up' });
      expect(await ledgerBalance(storeId)).toEqual({ balance: 8, spends: 1 });
      expect((await service.aiUsage(storeId)).aiCredits).toMatchObject({ fromPlan: 0 });
    });

    it('refuses when the balance is short and charges nothing', async () => {
      const { storeId } = await shop(0);
      await grantCredits(storeId, 3);
      await expect(service.consume(storeId, ask('too-big', 2))).rejects.toMatchObject({
        code: 'USAGE_ALLOWANCE_EXCEEDED',
      });
      expect(await ledgerBalance(storeId)).toEqual({ balance: 3, spends: 0 });
      expect(await usedInStore(storeId)).toEqual({ count: 0, total: 0 });
    });

    it('charges a repeated reference once', async () => {
      const { storeId } = await shop(0);
      await grantCredits(storeId, 10);
      const first = await service.consume(storeId, ask('retry-1'));
      const second = await service.consume(storeId, ask('retry-1'));
      expect(second).toEqual(first);
      expect(await ledgerBalance(storeId)).toEqual({ balance: 8, spends: 1 });
    });

    it('never spends more than the balance when consumes race', async () => {
      const { storeId } = await shop(0);
      await grantCredits(storeId, 5);
      const results = await Promise.allSettled(
        Array.from({ length: 4 }, () => service.consume(storeId, ask(randomUUID()))),
      );
      // 5 credits cover two answers of 2 credits each.
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
      expect(await ledgerBalance(storeId)).toEqual({ balance: 1, spends: 2 });
      expect(await usedInStore(storeId)).toEqual({ count: 2, total: 2 });
    });

    it('lets the plan allowance and purchased credits both count for hasAllowance', async () => {
      const { storeId } = await shop(2);
      expect(await service.hasAllowance(storeId, 'ai_ask', 2)).toBe(false);
      await grantCredits(storeId, 2);
      expect(await service.hasAllowance(storeId, 'ai_ask', 2)).toBe(true);
      expect(await service.hasAllowance(storeId, 'ai_ask', 3)).toBe(false);
    });

    it('does not let free reply drafts use purchased credits', async () => {
      const { storeId } = await shop(0, { ai_reply_draft: 1 });
      await grantCredits(storeId, 10);
      await service.consume(storeId, { unit: 'ai_reply_draft', quantity: 1, reference: 'd1' });
      await expect(
        service.consume(storeId, { unit: 'ai_reply_draft', quantity: 1, reference: 'd2' }),
      ).rejects.toMatchObject({ code: 'USAGE_ALLOWANCE_EXCEEDED' });
      expect(await ledgerBalance(storeId)).toEqual({ balance: 10, spends: 0 });
    });

    it('keeps purchased credits across a new plan period', async () => {
      const { storeId } = await shop(2);
      await grantCredits(storeId, 10);
      await service.consume(storeId, ask('plan-1'));
      await service.consume(storeId, ask('extra-1'));
      await startNextPeriod(storeId);
      const usage = await service.aiUsage(storeId);
      expect(usage.aiCredits).toMatchObject({ purchased: 8, fromPlan: 2 });
    });

    it('reports one credit total with the plan side from the ai_credits limit', async () => {
      const { storeId } = await shop(15);
      await grantCredits(storeId, 100);
      await service.consume(storeId, ask('ask-1', 2));

      const { aiCredits } = await service.aiUsage(storeId);

      expect(aiCredits).toEqual({
        total: 111,
        fromPlan: 6 + 5,
        purchased: 100,
        planAllowance: 15,
        planResetsAt: '2026-12-16T04:00:00.000Z',
      });
    });
  });
});
