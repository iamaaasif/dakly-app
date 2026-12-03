import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../platform/database/database.module';
import { StaffTransaction } from '../platform/database/staff-transaction';
import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { createHttpServer } from '../platform/http/http-server';
import { registerSessionCookies } from '../platform/http/session-cookie';
import { AdminHomeRepository } from './admin-home.repository';
import { AdminHomeService } from './admin-home.service';
import { AdminModule } from './admin.module';
import { StaffSessionsService } from './staff-sessions.service';

class TestModule {}
Module({ imports: [DatabaseModule, AuthModule, AdminModule] })(TestModule);
const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [],
  staffIds: string[] = [];
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

async function staff(
  role: 'ops' | 'super_admin' | 'support' | 'analyst' | 'finance' | 'trust_safety' = 'ops',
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
    .setProtectedHeader({ alg: 'RS256', kid: 'ops-reports' })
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

async function shopWithRuns(costs: number[], outcome = 'completed') {
  const storeId = randomUUID();
  storeIds.push(storeId);
  await database.pool.query('insert into stores(id,name) values($1,$2)', [storeId, 'রিনার দোকান']);
  for (const cost of costs)
    await database.pool.query(
      "insert into ai_runs(id,store_id,purpose,tier,model,prompt_version,cost_micro_usd,outcome,latency_ms) values(gen_random_uuid(),$1,'chat_reply','fast','report-test-model','v1',$2,$3,800)",
      [storeId, cost, outcome],
    );
  return storeId;
}

const get = (headers: Headers, url: string) => app.inject({ method: 'GET', url, headers });

beforeAll(async () => {
  vi.stubEnv('AI_DAILY_STORE_COST_CEILING_MICRO_USD', '5000000');
  vi.stubEnv('AI_DAILY_PLATFORM_BUDGET_MICRO_USD', '8000000');
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  vi.stubEnv('ADMIN_ORIGIN', 'http://localhost:3010');
  vi.stubEnv('WEB_ORIGINS', 'http://localhost:3000');
  vi.stubEnv('CLOUDFLARE_ACCESS_ISSUER', 'https://dakly-test.cloudflareaccess.com');
  vi.stubEnv('CLOUDFLARE_ACCESS_AUDIENCE', 'staff-app');
  vi.stubEnv(
    'CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS',
    JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'ops-reports' }] }),
  );
  vi.stubEnv('STAFF_SESSION_SIGNING_KEY', randomBytes(32).toString('base64'));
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
  await database.pool.query('delete from outbox_events where store_id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from payment_intents where store_id=any($1::uuid[])', [
    storeIds,
  ]);
  await database.pool.query('delete from invoices where store_id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from subscriptions where store_id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from data_requests where store_id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from ai_runs where store_id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from staff_audit_log where staff_user_id=any($1::uuid[])', [
    staffIds,
  ]);
  await database.pool.query('delete from staff_sessions where staff_user_id=any($1::uuid[])', [
    staffIds,
  ]);
  await database.pool.query('delete from stores where id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [staffIds]);
  await database.pool.end();
  await app?.close();
  vi.unstubAllEnvs();
});

describe('Staff AI cost and provider health reads over Fastify and Postgres', () => {
  it('ranks shops by AI cost today and flags the one over the ceiling', async () => {
    const heavy = await shopWithRuns([3_000_000, 3_500_000]);
    const light = await shopWithRuns([100_000]);

    const response = await get(await staff('finance'), '/admin/ai-cost');

    expect(response.statusCode, response.body).toBe(200);
    const shops = response.json().shops as {
      storeId: string;
      costMicroUsd: number;
      overCeiling: boolean;
    }[];
    expect(shops.find((shop) => shop.storeId === heavy)).toMatchObject({
      costMicroUsd: 6_500_000,
      overCeiling: true,
    });
    expect(shops.find((shop) => shop.storeId === light)).toMatchObject({
      costMicroUsd: 100_000,
      overCeiling: false,
    });
    expect(shops.findIndex((shop) => shop.storeId === heavy)).toBeLessThan(
      shops.findIndex((shop) => shop.storeId === light),
    );
  });

  it('counts failed and timed out AI runs in the provider error rate', async () => {
    await shopWithRuns([10, 10], 'failed');
    await shopWithRuns([10], 'timeout');
    await shopWithRuns([10], 'completed');

    const response = await get(await staff('ops'), '/admin/provider-health');

    expect(response.statusCode, response.body).toBe(200);
    const row = (response.json().providers as { provider: string }[]).find(
      (provider) => provider.provider === 'ai:report-test-model',
    );
    expect(row).toMatchObject({
      hourAttempts: 7,
      hourFailures: 3,
      dayAttempts: 7,
      dayFailures: 3,
      averageLatencyMsLastHour: 800,
    });
  });

  it('requires the staff session and limits dashboard data by role', async () => {
    const guest = await app.inject({ method: 'GET', url: '/admin/home' });
    expect([401, 403]).toContain(guest.statusCode);

    const support = await get(await staff('support'), '/admin/home');
    expect(support.statusCode, support.body).toBe(200);
    expect(support.json()).toEqual({
      day: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      signUps: expect.any(Number),
      assignedRequests: [],
    });

    const operations = await get(await staff('ops'), '/admin/home');
    expect(operations.statusCode, operations.body).toBe(200);
    expect(operations.json()).toMatchObject({
      newPayingShops: expect.any(Number),
      mrrPoisha: expect.any(Number),
      failedRenewals: expect.any(Number),
      providerHealth: expect.any(Array),
      aiSpend: { totalMicroUsd: expect.any(Number), budgetMicroUsd: 8_000_000 },
    });
    expect(operations.json()).not.toHaveProperty('openReconciliationItems');
    expect(operations.json()).not.toHaveProperty('openAbuseReports');

    const finance = await get(await staff('finance'), '/admin/home');
    expect(finance.statusCode, finance.body).toBe(200);
    expect(finance.json()).toHaveProperty('openReconciliationItems', expect.any(Number));
    expect(finance.json()).not.toHaveProperty('providerHealth');
  });

  it('uses the first live paid period and normalizes quarterly and yearly pre-VAT charges', async () => {
    const [monthly, quarterly, yearly, sandbox, readOnly, trial] = await Promise.all(
      Array.from({ length: 6 }, () => shopWithRuns([])),
    );
    const from = new Date('2050-03-01T00:00:00.000Z');
    const asOf = new Date('2050-03-01T12:00:00.000Z');
    const currentPeriodStart = '2050-03-01T02:00:00Z';
    await database.pool.query('update stores set created_at=$1 where id=any($2::uuid[])', [
      currentPeriodStart,
      [monthly, quarterly, sandbox, trial],
    ]);
    await database.pool.query(
      `insert into subscriptions
         (id, store_id, plan_id, status, current_period_price_poisha, current_period_start, current_period_end)
       select gen_random_uuid(), store_id, plans.id, case
         when store_id = $2::uuid then 'read_only'
         when store_id = $3::uuid then 'trialing' else 'active' end, 99000, $4, '2050-04-01T02:00:00Z'
       from unnest($1::uuid[]) as store_id cross join plans where plans.code='starter'`,
      [[monthly, quarterly, yearly, sandbox, readOnly, trial], readOnly, trial, currentPeriodStart],
    );
    for (const period of [
      { store: monthly, from: currentPeriodStart, to: '2050-04-01T02:00:00Z', net: 12000 },
      { store: quarterly, from: currentPeriodStart, to: '2050-06-01T02:00:00Z', net: 30000 },
      { store: yearly, from: '2050-02-01T02:00:00Z', to: '2051-02-01T02:00:00Z', net: 101000 },
      { store: yearly, from: '2051-02-01T02:00:00Z', to: '2052-02-01T02:00:00Z', net: 120000 },
      { store: sandbox, from: currentPeriodStart, to: '2050-04-01T02:00:00Z', net: 99000 },
      { store: readOnly, from: '2050-02-01T02:00:00Z', to: '2050-04-01T02:00:00Z', net: 99000 },
    ]) {
      const invoiceId = randomUUID();
      const vatPoisha = period.net * 0.15;
      const totalPoisha = period.net + vatPoisha;
      await database.pool.query(
        `insert into invoices (id, store_id, number, financial_year, lines, bill_to, subtotal_poisha,
          vat_rate_basis_points, vat_poisha, total_poisha, status, paid_at, purchase_kind, period_start, period_end)
         values ($1,$2,$3,'2049-50','[]','{}',$4,1500,$5,$6,'paid',$7,'subscription',$8,$9)`,
        [
          invoiceId,
          period.store,
          invoiceId,
          period.net,
          vatPoisha,
          totalPoisha,
          currentPeriodStart,
          period.from,
          period.to,
        ],
      );
      await database.pool.query(
        `insert into payment_intents (id, store_id, flow, purpose, gateway, amount_poisha, merchant_reference,
           status, verified_amount_poisha, expires_at, succeeded_at, is_sandbox, invoice_id)
         values (gen_random_uuid(),$1,'billing','subscription','nagad',$2,$3,'succeeded',$2,$4,$4,$5,$6)`,
        [
          period.store,
          totalPoisha,
          invoiceId,
          currentPeriodStart,
          period.store === sandbox,
          invoiceId,
        ],
      );
    }

    // Older receipts have no payment link, and the earliest receipts stored just UTC period dates.
    await database.pool.query(
      'update payment_intents set invoice_id=null where store_id in ($1, $2)',
      [monthly, yearly],
    );
    await database.pool.query(
      `update invoices
       set purchase_kind=null, period_start=null, period_end=null, paid_at='2050-02-01T02:00:00Z',
         lines='[{"name":"Starter plan, yearly (2050-02-01 to 2051-02-01)","amountPoisha":101000}]'
       where store_id=$1 and period_start='2050-02-01T02:00:00Z'`,
      [yearly],
    );
    await database.pool.query("update stores set status='suspended' where id=$1", [quarterly]);
    await database.pool.query(
      `insert into outbox_events (id, store_id, type, payload, occurred_at) values
       (gen_random_uuid(),$1,'subscription.past_due','{"attempt":0}','2050-03-01T04:00:00Z'),
       (gen_random_uuid(),$2,'subscription.past_due','{"attempt":0}','2050-03-01T05:00:00Z'),
       (gen_random_uuid(),$3,'subscription.past_due','{"attempt":1}','2050-03-01T06:00:00Z'),
       (gen_random_uuid(),$4,'subscription.past_due','{"attempt":0}','2050-02-28T17:59:59Z')`,
      [yearly, trial, quarterly, readOnly],
    );

    await expect(app.get(AdminHomeService).currentCompanyMetrics(from, asOf)).resolves.toEqual({
      signUps: 4,
      newPayingShops: 2,
      mrrPoisha: 30417,
    });
    await expect(
      app.get(AdminHomeRepository).operations({
        from: new Date('2050-02-28T18:00:00.000Z'),
        asOf,
        unconfirmedBefore: new Date('2050-02-26T12:00:00.000Z'),
        renewals: true,
        reconciliation: false,
        abuse: false,
        aiCost: false,
      }),
    ).resolves.toMatchObject({ failedRenewals: 1 });
  });

  it('lists only unfinished requests assigned to the signed-in staff member', async () => {
    const mine = randomUUID();
    const theirs = randomUUID();
    const headers = await staff('support', mine);
    await staff('support', theirs);
    const storeId = await shopWithRuns([]);
    const {
      rows: [assigned],
    } = await database.pool.query(
      `insert into data_requests(id, store_id, kind, status, handled_by_staff_id, due_at, note)
       values (gen_random_uuid(), $1, 'store_export', 'in_progress', $2, now(), 'private'),
              (gen_random_uuid(), $1, 'store_delete', 'in_progress', $3, now(), 'private'),
              (gen_random_uuid(), $1, 'contact_delete', 'done', $2, now(), 'private')
       returning id`,
      [storeId, mine, theirs],
    );

    const response = await get(headers, '/admin/home');

    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().assignedRequests).toEqual([
      { id: assigned.id, kind: 'store_export', dueAt: expect.any(String) },
    ]);
  });

  it('keeps support out of both reads and rejects a malformed day', async () => {
    const support = await staff('support');
    expect((await get(support, '/admin/provider-health')).statusCode).toBe(403);
    expect((await get(support, '/admin/ai-cost')).statusCode).toBe(403);
    expect((await get(await staff('ops'), '/admin/ai-cost?day=tomorrow')).statusCode).toBe(400);
  });
});
