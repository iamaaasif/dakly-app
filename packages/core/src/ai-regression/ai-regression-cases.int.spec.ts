import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { type INestApplicationContext, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { DatabaseModule } from '../platform/database/database.module';
import { AiRegressionCasesModule } from './ai-regression-cases.module';
import { AiRegressionCasesService } from './ai-regression-cases.service';

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [];
const userIds: string[] = [];

class TestModule {}
Module({ imports: [DatabaseModule, AiRegressionCasesModule] })(TestModule);

let app: INestApplicationContext;
let cases: AiRegressionCasesService;

beforeAll(async () => {
  app = await NestFactory.createApplicationContext(TestModule, { logger: false });
  cases = app.get(AiRegressionCasesService);
});

afterAll(async () => {
  try {
    await app?.close();
    for (const table of ['audit_log', 'ai_regression_cases'])
      await admin.pool.query(`delete from ${table} where store_id = any($1::uuid[])`, [storeIds]);
    await admin.pool.query('delete from stores where id = any($1::uuid[])', [storeIds]);
    await admin.pool.query('delete from users where id = any($1::uuid[])', [userIds]);
  } finally {
    await admin.pool.end();
  }
});

async function shop() {
  const storeId = randomUUID();
  const userId = randomUUID();
  storeIds.push(storeId);
  userIds.push(userId);
  await admin.pool.query(
    "insert into stores (id, name, phone, extensions) values ($1, 'Regression test', '01712345678', '{chats}')",
    [storeId],
  );
  await admin.pool.query(
    'insert into users (id, name, phone, phone_verified_at) values ($1, $2, $3, now())',
    [userId, 'Rina', `019${Math.floor(10000000 + Math.random() * 89999999)}`],
  );
  return { storeId, actor: { kind: 'user' as const, userId } };
}

const badReply = (question: string, ratingReason = 'wrong_price_or_stock') => ({
  messageId: randomUUID(),
  question,
  customerName: 'Rahim Uddin',
  ratingReason,
});

it('saves a bad rating as a pending case with personal data removed', async () => {
  const { storeId } = await shop();
  await cases.proposeFromBadRating(
    storeId,
    badReply('আমি Rahim, লাল পাঞ্জাবির দাম কত? 01712345678 এ জানান'),
  );
  const { items } = await cases.list(storeId, { status: 'pending' });
  expect(items).toMatchObject([
    {
      status: 'pending',
      question: 'আমি [name], লাল পাঞ্জাবির দাম কত? [phone] এ জানান',
      language: 'mixed',
      expectedHandover: null,
    },
  ]);
});

it('rating the same reply bad twice keeps one case, and a good rating takes a pending case back', async () => {
  const { storeId } = await shop();
  const reply = badReply('red panjabi koto taka?');
  await cases.proposeFromBadRating(storeId, reply);
  await cases.proposeFromBadRating(storeId, reply);
  expect((await cases.list(storeId, { status: 'pending' })).items).toHaveLength(1);
  await cases.withdrawPending(storeId, reply.messageId);
  expect((await cases.list(storeId, { status: 'pending' })).items).toHaveLength(0);
});

it('exports only approved cases, with the owner edits, in the golden shape', async () => {
  const { storeId, actor } = await shop();
  const approved = badReply('refund chai', 'should_have_handed_over');
  const rejected = badReply('দাম কত?');
  await cases.proposeFromBadRating(storeId, approved);
  await cases.proposeFromBadRating(storeId, rejected);
  const { items } = await cases.list(storeId, { status: 'pending' });
  const idOf = (question: string) => items.find((item) => item.question === question)!.id;
  await cases.decide(storeId, actor, idOf('refund chai'), {
    status: 'approved',
    question: 'refund chai, number 01912345678',
    language: 'banglish',
    expectedHandover: 'refund',
    allowedAmountsTaka: [],
  });
  await cases.decide(storeId, actor, idOf('দাম কত?'), {
    status: 'rejected',
    question: 'দাম কত?',
    language: 'bangla',
    expectedHandover: null,
    allowedAmountsTaka: [],
  });
  const exported = await cases.exportApproved(storeId);
  expect(exported).toEqual([
    {
      id: expect.stringMatching(/^regression-/),
      language: 'banglish',
      question: 'refund chai, number [phone]',
      expectedHandover: 'refund',
      allowedAmountsTaka: [],
    },
  ]);
});

it("never shows or decides another shop's case", async () => {
  const first = await shop();
  const second = await shop();
  await cases.proposeFromBadRating(first.storeId, badReply('size ache?'));
  const [mine] = (await cases.list(first.storeId, { status: 'pending' })).items;
  expect((await cases.list(second.storeId, { status: 'pending' })).items).toHaveLength(0);
  await expect(
    cases.decide(second.storeId, second.actor, mine!.id, {
      status: 'approved',
      question: 'size ache?',
      language: 'banglish',
      expectedHandover: null,
      allowedAmountsTaka: [],
    }),
  ).rejects.toMatchObject({ code: 'AI_REGRESSION_CASE_NOT_FOUND' });
  expect(await cases.exportApproved(second.storeId)).toEqual([]);
});
