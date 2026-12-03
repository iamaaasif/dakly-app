import 'reflect-metadata';

import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { RefundResponse } from '@dakly/contracts/admin-refunds';
import { createDatabase } from '@dakly/db/client';

import { AiCreditPoolService } from '../ai-credits/ai-credit-pool.service';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../platform/database/database.module';
import { StaffTransaction } from '../platform/database/staff-transaction';
import { StoreTransaction } from '../platform/database/store-transaction';
import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { createHttpServer } from '../platform/http/http-server';
import { registerSessionCookies } from '../platform/http/session-cookie';
import { AdminModule } from './admin.module';
import { StaffSessionsService } from './staff-sessions.service';

class TestModule {}
Module({ imports: [DatabaseModule, AuthModule, AdminModule] })(TestModule);
const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [],
  staffIds: string[] = [],
  billingOwnerIds: string[] = [];
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

async function fixture(role: 'support' | 'super_admin' | 'finance' | 'analyst' = 'finance') {
  const storeId = randomUUID(),
    staffId = randomUUID(),
    email = `${staffId}@example.test`;
  storeIds.push(storeId);
  staffIds.push(staffId);
  await database.pool.query('insert into stores(id,name) values($1,$2)', [storeId, 'রিনার দোকান']);
  await database.pool.query(
    'insert into staff_users(id,name,email,role,access_subject,enrolled_at) values($1::uuid,$2,$3,$4,$1::text,now())',
    [staffId, 'করিম', email, role],
  );
  const token = await app
    .get(StaffTransaction)
    .run(staffId, () =>
      app.get(StaffSessionsService).issue({ id: staffId, name: 'করিম', role }, '127.0.0.1'),
    );
  const assertion = await new SignJWT({ email, type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'admin-refund' })
    .setIssuer('https://dakly-test.cloudflareaccess.com')
    .setAudience('staff-app')
    .setSubject(staffId)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  return {
    storeId,
    staffId,
    headers: {
      host: 'localhost:3010',
      origin: 'http://localhost:3010',
      cookie: `dakly_staff=${token}`,
      'cf-access-jwt-assertion': assertion,
    },
  };
}
type Fixture = Awaited<ReturnType<typeof fixture>>;
const reason = 'Duplicate payment, customer asked for money back';

// Dakly's bKash billing account is real code against a scripted network.
let refundReply: () => Response = () => Response.json({});
const refundCalls: unknown[] = [];
function stubGateway() {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/token/grant'))
      return Response.json({ statusCode: '0000', id_token: 'token', expires_in: 3600 });
    refundCalls.push(JSON.parse(init.body as string));
    return refundReply();
  });
}
const completed = () =>
  Response.json({ statusCode: '0000', transactionStatus: 'Completed', refundTrxId: 'RF1' });

async function payment(storeId: string, paid = 20_000) {
  const id = randomUUID();
  await database.pool.query(
    `insert into payment_intents (id, store_id, flow, purpose, gateway, amount_poisha, merchant_reference,
       status, verified_amount_poisha, gateway_payment_id, gateway_transaction_id, expires_at, succeeded_at)
     values ($1,$2,'billing','subscription','bkash',$3,$4,'succeeded',$3,$5,$6, now() + interval '1 day', now())`,
    [id, storeId, paid, `ref-${id}`, `pay-${id}`, `trx-${id}`],
  );
  return id;
}
function refund(f: Fixture, paymentIntentId: string, amountPoisha: number, key = randomUUID()) {
  return app.inject({
    method: 'POST',
    url: `/admin/stores/${f.storeId}/refunds`,
    headers: f.headers,
    remoteAddress: `2001:db8:${randomInt(1, 65535).toString(16)}::1`,
    payload: { paymentIntentId, amountPoisha, reason, idempotencyKey: key, confirmed: true },
  });
}
function post(f: Fixture, path: string, payload: object) {
  return app.inject({
    method: 'POST',
    url: `/admin/stores/${f.storeId}/refunds${path}`,
    headers: f.headers,
    remoteAddress: `2001:db8:${randomInt(1, 65535).toString(16)}::1`,
    payload,
  });
}
async function state(paymentIntentId: string) {
  const intent = (
    await database.pool.query(
      'select status, refunded_poisha::int refunded_poisha, reserved_refund_poisha::int reserved_refund_poisha from payment_intents where id=$1',
      [paymentIntentId],
    )
  ).rows[0];
  const refunds = (
    await database.pool.query('select status from refunds where payment_intent_id=$1', [
      paymentIntentId,
    ])
  ).rows;
  return { intent, refunds: refunds.map((row) => row.status) };
}
// Pretends the gateway call started long ago, so it can no longer be running.
async function ageRefund(refundId: string) {
  await database.pool.query(
    "update refunds set created_at = now() - interval '1 hour' where id=$1",
    [refundId],
  );
}
async function audits(storeId: string) {
  return (
    await database.pool.query(
      "select count(*)::int n from staff_audit_log where store_id=$1 and action='refund.issued'",
      [storeId],
    )
  ).rows[0].n;
}

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  vi.stubEnv('ADMIN_ORIGIN', 'http://localhost:3010');
  vi.stubEnv('WEB_ORIGINS', 'http://localhost:3000');
  vi.stubEnv('CLOUDFLARE_ACCESS_ISSUER', 'https://dakly-test.cloudflareaccess.com');
  vi.stubEnv('CLOUDFLARE_ACCESS_AUDIENCE', 'staff-app');
  vi.stubEnv(
    'CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS',
    JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'admin-refund' }] }),
  );
  vi.stubEnv('STAFF_SESSION_SIGNING_KEY', randomBytes(32).toString('base64'));
  for (const name of ['APP_KEY', 'APP_SECRET', 'USERNAME', 'PASSWORD'])
    vi.stubEnv(`BKASH_BILLING_${name}`, 'test');
  stubGateway();
  app = await NestFactory.create<NestFastifyApplication>(
    TestModule,
    new FastifyAdapter(createHttpServer([])),
    { logger: false, abortOnError: false },
  );
  await registerSessionCookies(app);
  app.useGlobalFilters(new AppErrorFilter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(async () => {
  for (const table of ['ai_credit_ledger', 'ai_credit_purchases'])
    await database.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [storeIds]);
  await database.pool.query(
    'delete from invoices where credited_invoice_id is not null and store_id=any($1::uuid[])',
    [storeIds],
  );
  for (const table of [
    'ai_credit_quotes',
    'invoices',
    'refunds',
    'payment_events',
    'payment_intents',
    'subscriptions',
    'audit_log',
  ])
    await database.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [storeIds]);
  for (const table of [
    'staff_identity_contacts',
    'staff_user_links',
    'staff_audit_log',
    'staff_sessions',
  ])
    await database.pool.query(`delete from ${table} where staff_user_id=any($1::uuid[])`, [
      staffIds,
    ]);
  await database.pool.query('delete from memberships where user_id=any($1::uuid[])', [
    billingOwnerIds,
  ]);
  await database.pool.query('delete from users where id=any($1::uuid[])', [billingOwnerIds]);
  await database.pool.query('delete from stores where id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [staffIds]);
  await database.pool.end();
  await app?.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Staff refunds of billing payments over Fastify and Postgres', () => {
  it('refunds part of a payment, audits first and moves the money from reserved to refunded', async () => {
    const f = await fixture();
    const id = await payment(f.storeId);
    refundReply = completed;
    const response = await refund(f, id, 5000);
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<RefundResponse>()).toMatchObject({
      status: 'succeeded',
      amountPoisha: 5000,
      gatewayRefundId: 'RF1',
    });
    expect(refundCalls.at(-1)).toMatchObject({ amount: '50.00', trxId: `trx-${id}` });
    expect(await state(id)).toEqual({
      intent: { status: 'partially_refunded', refunded_poisha: 5000, reserved_refund_poisha: 0 },
      refunds: ['succeeded'],
    });
    expect(await audits(f.storeId)).toBe(1);
  });

  it('marks the payment refunded when the rest is refunded', async () => {
    const f = await fixture();
    const id = await payment(f.storeId, 10_000);
    refundReply = completed;
    expect((await refund(f, id, 4000)).statusCode).toBe(201);
    expect((await refund(f, id, 6000)).statusCode).toBe(201);
    expect((await state(id)).intent).toMatchObject({ status: 'refunded', refunded_poisha: 10_000 });
  });

  it('answers a retried key with the first refund and calls the gateway once', async () => {
    const f = await fixture();
    const id = await payment(f.storeId);
    refundReply = completed;
    const key = randomUUID();
    const calls = refundCalls.length;
    const first = await refund(f, id, 5000, key);
    const again = await refund(f, id, 5000, key);
    expect(again.json<RefundResponse>().id).toBe(first.json<RefundResponse>().id);
    expect(refundCalls.length - calls).toBe(1);
    expect(await audits(f.storeId)).toBe(1);
  });

  it('refuses more than is left and leaves no audit row behind', async () => {
    const f = await fixture();
    const id = await payment(f.storeId, 10_000);
    refundReply = completed;
    expect((await refund(f, id, 10_001)).statusCode).toBe(409);
    expect(await audits(f.storeId)).toBe(0);
    expect((await state(id)).refunds).toEqual([]);
  });

  it('releases the reserved amount when the gateway refuses', async () => {
    const f = await fixture();
    const id = await payment(f.storeId);
    refundReply = () => Response.json({ statusCode: '2062', statusMessage: 'Window closed' });
    const response = await refund(f, id, 5000);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'REFUND_REJECTED' } });
    expect(await state(id)).toEqual({
      intent: { status: 'succeeded', refunded_poisha: 0, reserved_refund_poisha: 0 },
      refunds: ['failed'],
    });
  });

  it('keeps the amount reserved when the gateway does not answer', async () => {
    const f = await fixture();
    const id = await payment(f.storeId);
    refundReply = () => new Response('down', { status: 500 });
    const response = await refund(f, id, 5000);
    expect(response.statusCode).toBe(201);
    expect(response.json<RefundResponse>().status).toBe('pending');
    expect(await state(id)).toEqual({
      intent: { status: 'succeeded', refunded_poisha: 0, reserved_refund_poisha: 5000 },
      refunds: ['pending'],
    });
  });

  it('lets only one of two simultaneous refunds take the last of the money', async () => {
    const f = await fixture();
    const id = await payment(f.storeId, 10_000);
    refundReply = completed;
    const answers = await Promise.all([refund(f, id, 6000), refund(f, id, 6000)]);
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([201, 409]);
    expect((await state(id)).intent).toMatchObject({ refunded_poisha: 6000 });
  });

  it('refuses support staff and a payment that belongs to another shop', async () => {
    const f = await fixture(),
      other = await fixture();
    const id = await payment(other.storeId);
    refundReply = completed;
    expect((await refund(await fixture('support'), id, 5000)).statusCode).toBe(403);
    expect((await refund(f, id, 5000)).statusCode).toBe(409);
    expect((await state(id)).refunds).toEqual([]);
  });

  it('lists the refundable payments of a shop', async () => {
    const f = await fixture();
    const id = await payment(f.storeId);
    const response = await app.inject({
      method: 'GET',
      url: `/admin/stores/${f.storeId}/refunds/payments`,
      headers: f.headers,
    });
    expect(response.json().payments).toEqual([
      expect.objectContaining({ id, refundablePoisha: 20_000, status: 'succeeded' }),
    ]);
  });

  it('records a refund made in the gateway panel, once, without calling the gateway', async () => {
    const f = await fixture();
    const id = await payment(f.storeId, 10_000);
    const calls = refundCalls.length;
    const body = {
      paymentIntentId: id,
      amountPoisha: 4000,
      reason,
      idempotencyKey: randomUUID(),
      gatewayReference: 'NAGAD-PANEL-77',
      confirmed: true,
    };
    const first = await post(f, '/record', body);
    expect(first.statusCode, first.body).toBe(201);
    expect(first.json<RefundResponse>()).toMatchObject({
      status: 'recorded_manually',
      gatewayRefundId: 'NAGAD-PANEL-77',
    });
    expect((await post(f, '/record', body)).json<RefundResponse>().id).toBe(
      first.json<RefundResponse>().id,
    );
    expect(refundCalls.length).toBe(calls);
    expect(await state(id)).toEqual({
      intent: { status: 'partially_refunded', refunded_poisha: 4000, reserved_refund_poisha: 0 },
      refunds: ['recorded_manually'],
    });
    expect(await audits(f.storeId)).toBe(0);
    const recorded = await database.pool.query(
      "select count(*)::int n from staff_audit_log where store_id=$1 and action='refund.recorded_manually'",
      [f.storeId],
    );
    expect(recorded.rows[0].n).toBe(1);
    expect(
      (await post(f, '/record', { ...body, idempotencyKey: randomUUID(), amountPoisha: 6001 }))
        .statusCode,
    ).toBe(409);
  });

  it('settles a pending refund from what the gateway panel shows, and only once', async () => {
    const f = await fixture();
    const paid = await payment(f.storeId);
    const lost = await payment(f.storeId);
    refundReply = () => new Response('down', { status: 500 });
    const first = (await refund(f, paid, 5000)).json<RefundResponse>();
    const second = (await refund(f, lost, 5000)).json<RefundResponse>();
    await ageRefund(first.id);
    await ageRefund(second.id);
    const list = await app.inject({
      method: 'GET',
      url: `/admin/stores/${f.storeId}/refunds/pending`,
      headers: f.headers,
    });
    expect(
      list
        .json()
        .refunds.map((row: { id: string }) => row.id)
        .sort(),
    ).toEqual([first.id, second.id].sort());
    const done = await post(f, `/${first.id}/resolve`, {
      outcome: 'refunded',
      gatewayReference: 'BKASH-PANEL-1',
      reason,
      confirmed: true,
    });
    expect(done.json<RefundResponse>().status).toBe('recorded_manually');
    expect((await state(paid)).intent).toMatchObject({
      refunded_poisha: 5000,
      reserved_refund_poisha: 0,
    });
    const released = await post(f, `/${second.id}/resolve`, {
      outcome: 'not_refunded',
      reason,
      confirmed: true,
    });
    expect(released.json<RefundResponse>().status).toBe('failed');
    expect((await state(lost)).intent).toMatchObject({
      refunded_poisha: 0,
      reserved_refund_poisha: 0,
    });
    const again = await post(f, `/${first.id}/resolve`, {
      outcome: 'not_refunded',
      reason,
      confirmed: true,
    });
    expect(again.statusCode).toBe(409);
    expect((await state(paid)).intent).toMatchObject({ refunded_poisha: 5000 });
  });

  it('refuses to settle a refund whose gateway call may still be running', async () => {
    const f = await fixture();
    const id = await payment(f.storeId);
    refundReply = () => new Response('down', { status: 500 });
    const fresh = (await refund(f, id, 5000)).json<RefundResponse>();
    const list = await app.inject({
      method: 'GET',
      url: `/admin/stores/${f.storeId}/refunds/pending`,
      headers: f.headers,
    });
    expect(list.json().refunds).toEqual([]);
    const attempt = await post(f, `/${fresh.id}/resolve`, {
      outcome: 'not_refunded',
      reason,
      confirmed: true,
    });
    expect(attempt.statusCode).toBe(409);
    expect((await state(id)).intent).toMatchObject({ reserved_refund_poisha: 5000 });
  });

  it('lists stalled refunds of every shop for staff, only once the gateway call must be over', async () => {
    const f = await fixture();
    const other = await fixture();
    const [oldId, freshId, otherId] = [
      await payment(f.storeId),
      await payment(f.storeId),
      await payment(other.storeId),
    ];
    refundReply = () => new Response('down', { status: 500 });
    const old = (await refund(f, oldId, 5000)).json<RefundResponse>();
    const fresh = (await refund(f, freshId, 5000)).json<RefundResponse>();
    const elsewhere = (await refund(other, otherId, 5000)).json<RefundResponse>();
    await ageRefund(old.id);
    await ageRefund(elsewhere.id);
    const queue = await app.inject({
      method: 'GET',
      url: '/admin/reconciliation/refunds',
      headers: f.headers,
    });
    const rows: { refundId: string; storeId: string; amountPoisha: number }[] =
      queue.json().refunds;
    expect(rows.find((row) => row.refundId === old.id)).toMatchObject({
      storeId: f.storeId,
      amountPoisha: 5000,
    });
    expect(rows.find((row) => row.refundId === elsewhere.id)?.storeId).toBe(other.storeId);
    expect(rows.some((row) => row.refundId === fresh.id)).toBe(false);
  });

  it('only lets the app role run the pending refund function', async () => {
    const { rows } = await database.pool.query(
      "select has_function_privilege('dakly_app', 'pending_refunds_before(timestamptz,integer)', 'execute') as app, has_function_privilege('public', 'pending_refunds_before(timestamptz,integer)', 'execute') as everyone",
    );
    expect(rows[0]).toEqual({ app: true, everyone: false });
  });
});

// A paid top-up of 1,000 credits for 200 taka, granted `grantedDaysAgo` days ago.
async function topUp(storeId: string, grantedDaysAgo = 1) {
  const intentId = await payment(storeId, 20_000);
  await database.pool.query("update payment_intents set purpose='ai_top_up' where id=$1", [
    intentId,
  ]);
  const quoteId = randomUUID(),
    invoiceId = randomUUID(),
    purchaseId = randomUUID();
  await database.pool.query(
    `insert into ai_credit_quotes (id, store_id, credits, subtotal_poisha, vat_rate_basis_points, vat_poisha, total_poisha, expires_at)
     values ($1,$2,1000,20000,0,0,20000, now() + interval '1 day')`,
    [quoteId, storeId],
  );
  await database.pool.query(
    `insert into invoices (id, store_id, number, financial_year, lines, bill_to, subtotal_poisha, vat_rate_basis_points, vat_poisha, total_poisha, status, paid_at, purchase_kind)
     values ($1,$2,$3,'2026-27','[{"name":"AI credits, 1,000 credits","amountPoisha":20000}]','{"name":"Shop"}',20000,0,0,20000,'paid',now(),'ai_top_up')`,
    [invoiceId, storeId, `DK-TEST-${invoiceId}`],
  );
  await database.pool.query(
    `insert into ai_credit_purchases (id, store_id, quote_id, payment_intent_id, gateway, credits, total_poisha, invoice_id, granted_at)
     values ($1,$2,$3,$4,'bkash',1000,20000,$5, now() - $6 * interval '1 day')`,
    [purchaseId, storeId, quoteId, intentId, invoiceId, grantedDaysAgo],
  );
  await database.pool.query(
    `insert into ai_credit_ledger (id, store_id, revision, kind, quantity_delta, balance_after, purchase_id, idempotency_key)
     values ($4,$1,1,'grant',1000,1000,$2,$3)`,
    [storeId, purchaseId, `purchase:${purchaseId}:grant`, randomUUID()],
  );
  return { intentId, purchaseId, invoiceId };
}
async function balance(storeId: string) {
  return (
    (
      await database.pool.query(
        'select balance_after::int b from ai_credit_ledger where store_id=$1 order by revision desc limit 1',
        [storeId],
      )
    ).rows[0]?.b ?? 0
  );
}
async function spendCredits(storeId: string, credits: number) {
  return app
    .get(StoreTransaction)
    .run(storeId, () =>
      app.get(AiCreditPoolService).spend(storeId, credits, `usage:test:${randomUUID()}`),
    );
}
async function refundOf(purchaseId: string) {
  return (
    await database.pool.query(
      'select refunded_at is not null refunded, credit_note_id from ai_credit_purchases where id=$1',
      [purchaseId],
    )
  ).rows[0];
}

describe('Staff refunds of AI top-ups', () => {
  it('takes back unused credits and issues a credit note for the same invoice', async () => {
    const f = await fixture();
    const { intentId, purchaseId, invoiceId } = await topUp(f.storeId);
    refundReply = completed;
    const response = await refund(f, intentId, 20_000);
    expect(response.statusCode, response.body).toBe(201);
    expect(await balance(f.storeId)).toBe(0);
    const note = (
      await database.pool.query(
        "select id, kind, total_poisha::int total, credited_invoice_id from invoices where store_id=$1 and kind='credit_note'",
        [f.storeId],
      )
    ).rows;
    expect(note).toEqual([
      {
        id: expect.any(String),
        kind: 'credit_note',
        total: 20_000,
        credited_invoice_id: invoiceId,
      },
    ]);
    expect(await refundOf(purchaseId)).toEqual({ refunded: true, credit_note_id: note[0].id });
    expect((await state(intentId)).intent.status).toBe('refunded');
  });

  it('shows staff why a refund is blocked, and refuses it without touching anything', async () => {
    const f = await fixture();
    const { intentId, purchaseId } = await topUp(f.storeId);
    expect(await spendCredits(f.storeId, 10)).toBe(true);
    const list = await app.inject({
      method: 'GET',
      url: `/admin/stores/${f.storeId}/refunds/payments`,
      headers: f.headers,
    });
    expect(list.json().payments[0].aiTopUp).toEqual({
      credits: 1000,
      blockedReason: 'credits_used',
    });
    refundReply = completed;
    const before = refundCalls.length;
    const response = await refund(f, intentId, 20_000);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'AI_TOP_UP_REFUND_NOT_ALLOWED' } });
    expect(await balance(f.storeId)).toBe(990);
    expect(refundCalls.length).toBe(before);
    expect(await audits(f.storeId)).toBe(0);
    expect(await refundOf(purchaseId)).toMatchObject({ refunded: false });
  });

  it('refuses after the refund window', async () => {
    const f = await fixture();
    const { intentId } = await topUp(f.storeId, 8);
    refundReply = completed;
    const response = await refund(f, intentId, 20_000);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      error: { message: 'The refund window for this top-up has passed' },
    });
    expect(await balance(f.storeId)).toBe(1000);
  });

  it('refuses a part of the amount', async () => {
    const f = await fixture();
    const { intentId } = await topUp(f.storeId);
    refundReply = completed;
    const response = await refund(f, intentId, 5000);
    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'AI_TOP_UP_REFUND_NOT_ALLOWED' } });
    expect(await balance(f.storeId)).toBe(1000);
  });

  it('gives the credits back when the gateway refuses, so the refund can be tried again', async () => {
    const f = await fixture();
    const { intentId, purchaseId } = await topUp(f.storeId);
    refundReply = () => Response.json({ statusCode: '2062', statusMessage: 'Window closed' });
    expect((await refund(f, intentId, 20_000)).statusCode).toBe(409);
    expect(await balance(f.storeId)).toBe(1000);
    expect(await refundOf(purchaseId)).toMatchObject({ refunded: false, credit_note_id: null });
    refundReply = completed;
    expect((await refund(f, intentId, 20_000)).statusCode).toBe(201);
    expect(await balance(f.storeId)).toBe(0);
  });

  it('keeps the credits out and waits for the credit note while the gateway is silent', async () => {
    const f = await fixture();
    const { intentId, purchaseId } = await topUp(f.storeId);
    refundReply = () => new Response('down', { status: 500 });
    const response = await refund(f, intentId, 20_000);
    expect(response.json<RefundResponse>().status).toBe('pending');
    expect(await balance(f.storeId)).toBe(0);
    expect(await refundOf(purchaseId)).toEqual({ refunded: true, credit_note_id: null });
    const second = await refund(f, intentId, 20_000);
    expect(second.json()).toMatchObject({ error: { code: 'AI_TOP_UP_REFUND_NOT_ALLOWED' } });
  });

  it('lets exactly one of a spend and a refund started together win', async () => {
    const f = await fixture();
    const { intentId, purchaseId } = await topUp(f.storeId);
    refundReply = completed;
    const [response, spent] = await Promise.all([
      refund(f, intentId, 20_000),
      spendCredits(f.storeId, 1000),
    ]);
    const refunded = response.statusCode === 201;
    expect(refunded).not.toBe(spent);
    expect(await balance(f.storeId)).toBe(0);
    expect((await refundOf(purchaseId)).refunded).toBe(refunded);
  });

  it('records a refund made in the gateway panel and takes the credits back with it', async () => {
    const f = await fixture();
    const { intentId, purchaseId } = await topUp(f.storeId);
    const response = await post(f, '/record', {
      paymentIntentId: intentId,
      amountPoisha: 20_000,
      reason,
      idempotencyKey: randomUUID(),
      confirmed: true,
      gatewayReference: 'NAGAD-123',
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(await balance(f.storeId)).toBe(0);
    expect((await refundOf(purchaseId)).credit_note_id).toEqual(expect.any(String));
  });
});

describe('Staff shop billing tab', () => {
  const root = (f: Fixture) => `/admin/stores/${f.storeId}/billing`;
  const request = (f: Fixture, method: 'GET' | 'POST', path = '', payload?: object) =>
    app.inject({ method, url: root(f) + path, headers: f.headers, payload });

  it('shows only the target shop’s billing metadata to billing readers', async () => {
    const analyst = await fixture('analyst');
    const other = await fixture();
    const support = await fixture('support');
    const id = await payment(analyst.storeId, 12_300);
    const otherId = await payment(other.storeId, 34_500);
    await database.pool.query(
      "update payment_intents set gateway='nagad', is_sandbox=true where id=$1",
      [id],
    );
    const forbidden = await request(support, 'GET');
    expect(forbidden.statusCode, forbidden.body).toBe(403);
    const response = await request(analyst, 'GET');
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({
      subscription: null,
      invoices: { invoices: [] },
      payments: {
        rows: [
          expect.objectContaining({ id, gateway: 'nagad', amountPoisha: 12300, isSandbox: true }),
        ],
      },
    });
    expect(response.body).not.toContain(otherId);
    expect(response.json().payments.rows[0]).not.toHaveProperty('gatewayPaymentId');
    const paged = await request(analyst, 'GET', `?paymentCursor=${id}`);
    expect(paged.statusCode, paged.body).toBe(200);
    expect(paged.json().payments.rows).toEqual([]);

    const denied = await request(analyst, 'POST', '/changes', {
      kind: 'plan',
      planCode: 'starter',
      reason,
      confirmed: true,
    });
    expect(denied.statusCode, denied.body).toBe(403);
  });

  it('refuses billing history for a shop the staff reader owns', async () => {
    const f = await fixture('analyst');
    const owner = randomUUID();
    billingOwnerIds.push(owner);
    await database.pool.query("insert into users(id,name,email) values($1,'Owner',$2)", [
      owner,
      `${owner}@example.test`,
    ]);
    await database.pool.query(
      "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,'owner','active')",
      [f.storeId, owner],
    );
    await database.pool.query(
      'insert into staff_user_links(id,staff_user_id,user_id) values(gen_random_uuid(),$1,$2)',
      [f.staffId, owner],
    );
    const denied = await request(f, 'GET');
    expect(denied.statusCode, denied.body).toBe(403);
    expect(denied.json().error.code).toBe('SUPPORT_DENIED');
  });

  it('audits an absolute trial extension and schedules the plan only after checkout clears', async () => {
    const f = await fixture();
    const subscriptionId = randomUUID();
    await database.pool.query(
      `insert into subscriptions(id, store_id, plan_id, status, current_period_price_poisha,
         trial_ends_at, current_period_start, current_period_end)
       select $1, $2, id, 'trialing', 149000, now() + interval '7 days',
         now(), now() + interval '7 days' from plans where code='starter'`,
      [subscriptionId, f.storeId],
    );
    const deadline = new Date(Date.now() + 14 * 86_400_000).toISOString();
    const extension = { kind: 'trial', trialEndsAt: deadline, reason, confirmed: true };
    const scheduled = { kind: 'plan', planCode: 'free', reason, confirmed: true };
    const first = await request(f, 'POST', '/changes', extension);
    expect(first.statusCode, first.body).toBe(201);
    const replay = await request(f, 'POST', '/changes', extension);
    expect(replay.statusCode, replay.body).toBe(409);

    const attempt = await payment(f.storeId);
    await database.pool.query(
      "update payment_intents set status='pending', gateway='nagad', is_sandbox=true, expires_at=now()-interval '1 second' where id=$1",
      [attempt],
    );
    const outstanding = await request(f, 'POST', '/changes', scheduled);
    expect(outstanding.statusCode, outstanding.body).toBe(409);
    expect(outstanding.json().error.code).toBe('SHOP_BILLING_CHECKOUT_OPEN');
    await database.pool.query("update payment_intents set status='failed' where id=$1", [attempt]);

    const plan = await request(f, 'POST', '/changes', scheduled);
    expect(plan.statusCode, plan.body).toBe(201);
    const repeatedPlan = await request(f, 'POST', '/changes', scheduled);
    expect(repeatedPlan.statusCode, repeatedPlan.body).toBe(409);
    const current = await request(f, 'GET');
    expect(current.statusCode, current.body).toBe(200);
    expect(current.json().subscription).toMatchObject({
      planCode: 'starter',
      pendingPlanName: 'Free',
      status: 'trialing',
      trialEndsAt: deadline,
      currentPeriodEnd: deadline,
    });
    const audit = await database.pool.query(
      `select action, reason from staff_audit_log
       where store_id=$1 and target_id=$2 and action like 'subscription.%' order by created_at`,
      [f.storeId, subscriptionId],
    );
    expect(audit.rows).toEqual([
      { action: 'subscription.trial_extended', reason },
      { action: 'subscription.plan_change_scheduled', reason },
    ]);
  });
});
