import 'reflect-metadata';

import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { nightlySettlementFeed } from '../../test/settlement-job-feed';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../platform/database/database.module';
import { StaffTransaction } from '../platform/database/staff-transaction';
import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { createHttpServer } from '../platform/http/http-server';
import { registerSessionCookies } from '../platform/http/session-cookie';
import { AdminModule } from './admin.module';
import { StaffSessionsService } from './staff-sessions.service';

class TestModule {}
Module({ imports: [DatabaseModule, AuthModule, AdminModule] })(TestModule);
const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
const staffIds: string[] = [];
const gateway = vi.fn<typeof fetch>();
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

async function staff(
  role: 'finance' | 'ops' | 'super_admin' | 'analyst' = 'finance',
  staffId = randomUUID(),
) {
  const email = `${staffId}@example.test`;
  staffIds.push(staffId);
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
    .setProtectedHeader({ alg: 'RS256', kid: 'reconciliation' })
    .setIssuer('https://dakly-test.cloudflareaccess.com')
    .setAudience('staff-app')
    .setSubject(staffId)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  return {
    host: 'localhost:3010',
    origin: 'http://localhost:3010',
    cookie: `dakly_staff=${token}`,
    'cf-access-jwt-assertion': assertion,
  };
}
type Headers = Awaited<ReturnType<typeof staff>>;

const lineIds: string[] = [];
const storeIds: string[] = [];
const memberIds: string[] = [];
const close = {
  action: 'gateway_error',
  reason: 'Gateway reported a duplicate line',
  confirmed: true,
};

function request(headers: Headers, method: 'GET' | 'POST', url: string, payload?: object) {
  return app.inject({
    method,
    url,
    headers,
    remoteAddress: `2001:db8:${randomInt(1, 65535).toString(16)}::1`,
    payload,
  });
}

async function line(status = 'unmatched', gateway = 'bkash', transactionId?: string) {
  const id = randomUUID();
  lineIds.push(id);
  await database.pool.query(
    "insert into gateway_settlement_lines(id,gateway,settlement_date,gateway_transaction_id,amount_poisha,status) values($1::uuid,$3,'2026-11-20',$4,149000,$2)",
    [id, status, gateway, transactionId ?? id],
  );
  return id;
}

async function payment({
  days = 4,
  settled = false,
  sandbox = false,
  gateway = 'bkash',
  amount = 149000,
  shop = false,
} = {}) {
  const storeId = randomUUID(),
    id = randomUUID();
  const source = shop
    ? { flow: 'shop', purpose: 'order_full', gateway: 'manual' }
    : { flow: 'billing', purpose: 'subscription', gateway };
  storeIds.push(storeId);
  await database.pool.query('insert into stores(id,name) values ($1,$2)', [storeId, 'রিনার দোকান']);
  await database.pool.query(
    `insert into payment_intents (id, store_id, flow, purpose, gateway, amount_poisha, merchant_reference,
       status, verified_amount_poisha, gateway_payment_id, gateway_transaction_id, expires_at, succeeded_at,
       settled_at, is_sandbox)
     values ($1,$2,$11,$12,$3,$4,$5,'succeeded',$4,$6,$7,now(),
       now() - $8 * interval '1 day',case when $9 then now() end,$10)`,
    [
      id,
      storeId,
      source.gateway,
      amount,
      `ref-${id}`,
      `pay-${id}`,
      `trx-${id}`,
      days,
      settled,
      sandbox,
      source.flow,
      source.purpose,
    ],
  );
  return { id, storeId, transactionId: `trx-${id}` };
}

async function matchedLine(intentId: string, gateway: string) {
  const id = await line('matched', gateway);
  await database.pool.query(
    'update gateway_settlement_lines set payment_intent_id=$1 where id=$2',
    [intentId, id],
  );
  return id;
}

async function statusOf(id: string) {
  const rows = await database.pool.query(
    'select status, note from gateway_settlement_lines where id=$1',
    [id],
  );
  return rows.rows[0] as { status: string; note: string | null };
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
    JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'reconciliation' }] }),
  );
  vi.stubEnv('STAFF_SESSION_SIGNING_KEY', randomBytes(32).toString('base64'));
  for (const name of ['APP_KEY', 'APP_SECRET', 'USERNAME', 'PASSWORD'])
    vi.stubEnv(`BKASH_BILLING_${name}`, 'test');
  vi.stubGlobal('fetch', gateway);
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
  await database.pool.query('delete from gateway_settlement_lines where id=any($1::uuid[])', [
    lineIds,
  ]);
  await database.pool.query('delete from staff_audit_log where staff_user_id=any($1::uuid[])', [
    staffIds,
  ]);
  await database.pool.query('delete from staff_sessions where staff_user_id=any($1::uuid[])', [
    staffIds,
  ]);
  for (const table of ['refunds', 'payment_events', 'payment_intents', 'audit_log'])
    await database.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [storeIds]);
  await database.pool.query('delete from staff_user_links where staff_user_id=any($1::uuid[])', [
    staffIds,
  ]);
  await database.pool.query('delete from memberships where user_id=any($1::uuid[])', [memberIds]);
  await database.pool.query('delete from stores where id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from users where id=any($1::uuid[])', [memberIds]);
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [staffIds]);
  await database.pool.end();
  await app?.close();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('Staff reconciliation queue over Fastify and Postgres', () => {
  it('lists open lines and closes one with an audit row', async () => {
    const headers = await staff();
    const open = await line();
    const matched = await line('matched');

    const list = await request(headers, 'GET', '/admin/reconciliation');
    const ids = list.json().lines.map((row: { id: string }) => row.id);
    expect(ids).toContain(open);
    expect(ids).not.toContain(matched);

    const response = await request(headers, 'POST', `/admin/reconciliation/lines/${open}`, close);
    expect(response.statusCode, response.body).toBe(201);
    expect(await statusOf(open)).toEqual({ status: 'gateway_error', note: close.reason });
    const audit = await database.pool.query(
      'select 1 from staff_audit_log where target_id=$1 and action=$2',
      [open, 'settlement_line.gateway_error'],
    );
    expect(audit.rowCount).toBe(1);
  });

  it('escalates a line, which stays open, and refuses a closed line without an audit row', async () => {
    const headers = await staff();
    const id = await line();
    const escalate = { ...close, action: 'escalated' };
    expect(
      (await request(headers, 'POST', `/admin/reconciliation/lines/${id}`, escalate)).statusCode,
    ).toBe(201);
    expect(
      (await request(headers, 'GET', '/admin/reconciliation'))
        .json()
        .lines.map((row: { id: string }) => row.id),
    ).toContain(id);

    const closed = await line('matched');
    const refused = await request(headers, 'POST', `/admin/reconciliation/lines/${closed}`, close);
    expect(refused.statusCode).toBe(409);
    const audit = await database.pool.query('select 1 from staff_audit_log where target_id=$1', [
      closed,
    ]);
    expect(audit.rowCount).toBe(0);
  });

  it('refuses a missing confirmation, an unknown line and the wrong role', async () => {
    const finance = await staff();
    const id = await line();
    const url = `/admin/reconciliation/lines/${id}`;
    expect((await request(finance, 'POST', url, { ...close, confirmed: false })).statusCode).toBe(
      400,
    );
    expect(
      (await request(finance, 'POST', `/admin/reconciliation/lines/${randomUUID()}`, close))
        .statusCode,
    ).toBe(404);
    const ops = await staff('ops');
    expect((await request(ops, 'POST', url, close)).statusCode).toBe(403);
    const analyst = await staff('analyst');
    expect((await request(analyst, 'GET', '/admin/reconciliation')).statusCode).toBe(200);
    expect((await request(analyst, 'POST', url, close)).statusCode).toBe(403);
    expect((await statusOf(id)).status).toBe('unmatched');
  });

  it('lists verified live billing payments overdue for settlement across shops', async () => {
    const headers = await staff('analyst');
    const old = await payment();
    const alsoOld = await payment({ days: 3 });
    const recent = await payment({ days: 2 });
    const settled = await payment({ settled: true });
    const sandbox = await payment({ sandbox: true });
    const shop = await payment({ shop: true });
    const response = await request(headers, 'GET', '/admin/reconciliation/unconfirmed');
    expect(response.statusCode, response.body).toBe(200);
    expect((await request(headers, 'GET', '/admin/reconciliation/matched')).statusCode).toBe(403);
    const ids = response.json().payments.map((row: { id: string }) => row.id);
    expect(ids).toEqual(expect.arrayContaining([old.id, alsoOld.id]));
    for (const row of [recent, settled, sandbox, shop]) expect(ids).not.toContain(row.id);
  });

  it('manually matches a verified payment once under contention and records the reason', async () => {
    const finance = await staff();
    const analyst = await staff('analyst');
    const intent = await payment();
    const ids = [await line(), await line('escalated')];
    const input = {
      paymentIntentId: intent.id,
      reason: 'Verified the report reference by hand',
      confirmed: true,
    };
    const match = (id: string, headers = finance) =>
      request(headers, 'POST', `/admin/reconciliation/lines/${id}/match`, input);

    expect((await match(ids[0]!, analyst)).statusCode).toBe(403);
    const responses = await Promise.all(ids.map((id) => match(id)));
    expect(responses.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    const matched = await database.pool.query(
      "select id from gateway_settlement_lines where payment_intent_id=$1 and status='matched'",
      [intent.id],
    );
    expect(matched.rowCount).toBe(1);
    const audit = await database.pool.query(
      "select target_id, reason from staff_audit_log where target_id=any($1::uuid[]) and action='settlement_line.matched'",
      [ids],
    );
    expect(audit.rows).toEqual([{ target_id: matched.rows[0].id, reason: input.reason }]);
    const stale = await request(finance, 'GET', '/admin/reconciliation/unconfirmed');
    expect(stale.json().payments.map((row: { id: string }) => row.id)).not.toContain(intent.id);
  });

  it('leaves both sides unchanged when the line is closed or the verified gross differs', async () => {
    const headers = await staff();
    const matching = await payment();
    const mismatched = await payment({ amount: 148999 });
    const closed = await line('gateway_error');
    const open = await line();
    for (const [id, intent] of [
      [closed, matching],
      [open, mismatched],
    ] as const) {
      const response = await request(headers, 'POST', `/admin/reconciliation/lines/${id}/match`, {
        paymentIntentId: intent.id,
        reason: close.reason,
        confirmed: true,
      });
      expect(response.statusCode, response.body).toBe(409);
    }
    expect((await statusOf(open)).status).toBe('unmatched');
    const unchanged = await database.pool.query(
      'select id from payment_intents where id=any($1::uuid[]) and settled_at is null',
      [[matching.id, mismatched.id]],
    );
    expect(unchanged.rowCount).toBe(2);
    const audit = await database.pool.query(
      'select 1 from staff_audit_log where target_id=any($1::uuid[])',
      [[open, closed]],
    );
    expect(audit.rowCount).toBe(0);
  });

  it('refuses to match a payment for a shop the staff member owns', async () => {
    const staffId = randomUUID();
    const headers = await staff('finance', staffId);
    const intent = await payment();
    const userId = randomUUID();
    memberIds.push(userId);
    await database.pool.query("insert into users(id,name,email) values($1,'Owner',$2)", [
      userId,
      `${userId}@example.test`,
    ]);
    await database.pool.query(
      "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,'owner','active')",
      [intent.storeId, userId],
    );
    await database.pool.query(
      'insert into staff_user_links(id,staff_user_id,user_id) values(gen_random_uuid(),$1,$2)',
      [staffId, userId],
    );
    const id = await line();
    const response = await request(headers, 'POST', `/admin/reconciliation/lines/${id}/match`, {
      paymentIntentId: intent.id,
      reason: close.reason,
      confirmed: true,
    });
    expect(response.statusCode, response.body).toBe(403);
    expect((await statusOf(id)).status).toBe('unmatched');
    const audit = await database.pool.query('select 1 from staff_audit_log where target_id=$1', [
      id,
    ]);
    expect(audit.rowCount).toBe(0);
  });

  it('keeps an exact gateway reference paired with its own payment across shops', async () => {
    const headers = await staff();
    const original = await payment();
    const other = await payment();
    const exact = await line('unmatched', 'bkash', original.transactionId);
    const alternate = await line('unmatched');
    for (const [lineId, paymentIntentId] of [
      [exact, other.id],
      [alternate, original.id],
    ]) {
      const response = await request(
        headers,
        'POST',
        `/admin/reconciliation/lines/${lineId}/match`,
        {
          paymentIntentId,
          reason: close.reason,
          confirmed: true,
        },
      );
      expect(response.statusCode, response.body).toBe(409);
    }
    expect((await statusOf(exact)).status).toBe('unmatched');
    expect((await statusOf(alternate)).status).toBe('unmatched');
    const remaining = await database.pool.query(
      'select id from payment_intents where id=any($1::uuid[]) and settled_at is null',
      [[original.id, other.id]],
    );
    expect(remaining.rowCount).toBe(2);
  });

  it('binds a recorded Nagad refund to its matched line and retries once', async () => {
    const headers = await staff();
    const analyst = await staff('analyst');
    const intent = await payment({ gateway: 'nagad', settled: true });
    const other = await payment({ gateway: 'nagad', settled: true });
    const id = await matchedLine(intent.id, 'nagad');
    const unmatched = await line('unmatched', 'nagad');
    const url = `/admin/reconciliation/lines/${id}/refund`;
    const input = {
      amountPoisha: 2000,
      gatewayReference: 'NAGAD-REF',
      idempotencyKey: randomUUID(),
      reason: 'Refunded the duplicate in Nagad',
      confirmed: true,
    };
    expect((await request(analyst, 'GET', url)).statusCode).toBe(403);
    expect((await request(analyst, 'POST', `${url}/record`, input)).statusCode).toBe(403);
    const details = await request(headers, 'GET', url);
    expect(details.json().payments.map((row: { id: string }) => row.id)).toEqual([intent.id]);
    expect(
      (await request(headers, 'POST', `${url}/record`, { ...input, paymentIntentId: other.id }))
        .statusCode,
    ).toBe(400);
    expect(
      (
        await request(
          headers,
          'POST',
          `/admin/reconciliation/lines/${unmatched}/refund/record`,
          input,
        )
      ).statusCode,
    ).toBe(409);
    const result = await request(headers, 'POST', `${url}/record`, input);
    expect(result.statusCode, result.body).toBe(201);
    expect(result.json()).toMatchObject({ status: 'recorded_manually', amountPoisha: 2000 });
    const retry = await request(headers, 'POST', `${url}/record`, input);
    expect(retry.json()).toEqual(result.json());
    const refunds = await database.pool.query(
      'select payment_intent_id from refunds where idempotency_key=$1',
      [input.idempotencyKey],
    );
    expect(refunds.rows).toEqual([{ payment_intent_id: intent.id }]);
  });

  it('sends one gateway refund and records the originating settlement line', async () => {
    const headers = await staff();
    const analyst = await staff('analyst');
    const intent = await payment({ settled: true });
    const id = await matchedLine(intent.id, 'bkash');
    const url = `/admin/reconciliation/lines/${id}/refund`;
    const calls: object[] = [];
    gateway.mockImplementation(async (url, request) => {
      if (String(url).endsWith('/token/grant'))
        return Response.json({ statusCode: '0000', id_token: 'test-token', expires_in: 3600 });
      calls.push(JSON.parse(request?.body as string));
      return Response.json({
        statusCode: '0000',
        transactionStatus: 'Completed',
        refundTrxId: 'BKASH-REF',
      });
    });
    try {
      const input = {
        amountPoisha: 2000,
        idempotencyKey: randomUUID(),
        confirmed: true,
        reason: close.reason,
      };
      expect((await request(analyst, 'POST', url, input)).statusCode).toBe(403);
      const result = await request(headers, 'POST', url, input);
      expect(result.statusCode, result.body).toBe(201);
      expect(result.json()).toMatchObject({ status: 'succeeded', gatewayRefundId: 'BKASH-REF' });
      expect((await request(headers, 'POST', url, input)).json()).toEqual(result.json());
      expect(calls).toEqual([expect.objectContaining({ trxId: intent.transactionId })]);
      const audit = await database.pool.query(
        "select action_details->>'settlementLineId' as line_id from staff_audit_log where target_id=$1",
        [input.idempotencyKey],
      );
      expect(audit.rows).toEqual([{ line_id: id }]);
    } finally {
      gateway.mockReset();
    }
  });

  it('feeds loaded settlement lines through the nightly sweep and leaves mismatches in the staff queue', async () => {
    const headers = await staff();
    const exact = await payment();
    const amountDiffers = await payment({ amount: 148_999 });
    const manual = await payment();
    const sandbox = await payment({ sandbox: true });
    const exactLine = await line('unmatched', 'bkash', exact.transactionId);
    const leftover = await line('unmatched', 'bkash', amountDiffers.transactionId);
    const sandboxLine = await line('unmatched', 'bkash', sandbox.transactionId);
    const automaticLine = await line('unmatched', 'bkash', manual.transactionId);
    const staffLine = await line('escalated');
    const runFeed = await nightlySettlementFeed(app);
    await runFeed(exact.storeId);
    await runFeed(exact.storeId);
    await runFeed(amountDiffers.storeId);
    await runFeed(sandbox.storeId);
    const [, staffResponse] = await Promise.all([
      runFeed(manual.storeId),
      request(headers, 'POST', `/admin/reconciliation/lines/${staffLine}/match`, {
        paymentIntentId: manual.id,
        reason: close.reason,
        confirmed: true,
      }),
    ]);
    expect(await statusOf(exactLine)).toMatchObject({ status: 'matched' });
    const claimed = await database.pool.query(
      "select id from gateway_settlement_lines where status='matched' and payment_intent_id=$1",
      [manual.id],
    );
    expect(staffResponse.statusCode).toBe(409);
    expect(claimed.rows).toEqual([{ id: automaticLine }]);
    const open = await request(headers, 'GET', '/admin/reconciliation');
    const ids = open.json().lines.map((row: { id: string }) => row.id);
    expect(ids).toEqual(expect.arrayContaining([leftover, sandboxLine]));
    expect(ids).not.toContain(exactLine);
    const matched = await request(headers, 'GET', '/admin/reconciliation/matched');
    expect(matched.json().lines.map((row: { id: string }) => row.id)).toContain(exactLine);
  });
});
