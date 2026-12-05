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
    const [monthly, quarterly, yearly, sandbox, readOnly, trial, expiredTrial] = await Promise.all(
      Array.from({ length: 7 }, () => shopWithRuns([])),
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
         (id, store_id, plan_id, status, current_period_price_poisha, current_period_start, current_period_end, trial_ends_at)
       select gen_random_uuid(), store_id, plans.id, case
         when store_id = $2::uuid then 'read_only'
         when store_id = any($3::uuid[]) then 'trialing' else 'active' end, 99000, $4, '2050-04-01T02:00:00Z',
         case when store_id = $5::uuid then '2050-03-02T00:00:00Z'::timestamptz
              when store_id = $6::uuid then $7::timestamptz end
       from unnest($1::uuid[]) as store_id cross join plans where plans.code='starter'`,
      [
        [monthly, quarterly, yearly, sandbox, readOnly, trial, expiredTrial],
        readOnly,
        [trial, expiredTrial],
        currentPeriodStart,
        trial,
        expiredTrial,
        asOf,
      ],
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

    await expect(app.get(AdminHomeRepository).currentCompanyMetrics(from, asOf)).resolves.toEqual({
      signUps: 4,
      newPayingShops: 2,
      mrrPoisha: 30417,
    });
    await expect(app.get(AdminHomeRepository).companyReport(from, asOf, true)).resolves.toEqual({
      signUps: 4,
      newPayingShops: 2,
      mrrPoisha: 30417,
      payingShops: 3,
      activeTrials: 1,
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

  it('uses the discounted yearly run rate for upgrades and counts a first Free upgrade', async () => {
    const [yearly, free] = await Promise.all([shopWithRuns([]), shopWithRuns([])]);
    const periodStart = '2052-01-15T00:00:00Z';
    const periodEnd = '2053-01-15T00:00:00Z';
    const paidAt = '2052-12-31T00:00:00Z';
    const coupon = randomUUID();
    await database.pool.query(
      `insert into coupons (id, code, kind, duration, duration_months, discount_percent, valid_from)
       values ($1::uuid, $1::uuid::text, 'percent', 'months', 2, 25, $2)`,
      [coupon, periodStart],
    );
    try {
      await database.pool.query(
        `insert into subscriptions
           (id, store_id, plan_id, status, billing_cycle, current_period_price_poisha,
            current_period_start, current_period_end, coupon_id, coupon_ends_at)
         select gen_random_uuid(), shop, plans.id, 'active', 'yearly', 240000,
           case when shop = $2 then $3::timestamptz else $4::timestamptz end,
           case when shop = $2 then '2054-01-15T00:00:00Z'::timestamptz else $3::timestamptz end,
           case when shop = $2 then $5::uuid end,
           case when shop = $2 then '2052-03-15T00:00:00Z'::timestamptz end
         from unnest($1::uuid[]) as shop cross join plans where plans.code = 'starter'`,
        [[yearly, free], yearly, periodEnd, periodStart, coupon],
      );
      for (const [storeId, started, ends, subtotal, terms] of [
        [yearly, periodStart, periodEnd, 90000, null],
        [
          yearly,
          paidAt,
          periodEnd,
          3700,
          { billingCycle: 'yearly', upgrade: { pricePoisha: 240000 } },
        ],
        [yearly, periodEnd, '2054-01-15T00:00:00Z', 600000, null],
        [
          free,
          paidAt,
          periodEnd,
          4900,
          { billingCycle: 'yearly', upgrade: { pricePoisha: 120000 } },
        ],
      ] as const) {
        const invoice = randomUUID();
        await database.pool.query(
          `insert into invoices (id, store_id, number, financial_year, lines, bill_to,
             subtotal_poisha, vat_rate_basis_points, vat_poisha, total_poisha, status,
             paid_at, purchase_kind, period_start, period_end)
           values ($1::uuid,$2,$1::uuid::text,'2052-53','[]','{}',$3,0,0,$3,'paid',$4,'subscription',$5,$6)`,
          [
            invoice,
            storeId,
            subtotal,
            started === periodStart ? periodStart : paidAt,
            started,
            ends,
          ],
        );
        await database.pool.query(
          `insert into payment_intents (id, store_id, flow, purpose, gateway, amount_poisha,
             merchant_reference, status, verified_amount_poisha, expires_at, succeeded_at,
             invoice_id, subscription_terms)
           values (gen_random_uuid(),$1,'billing','subscription','nagad',$2,$3::uuid::text,'succeeded',$2,$4,$4,$3::uuid,$5)`,
          [storeId, subtotal, invoice, paidAt, terms],
        );
      }

      const repository = app.get(AdminHomeRepository);
      const from = new Date('2052-12-01T00:00:00Z');
      const asOf = new Date('2053-01-01T00:00:00Z');
      await expect(repository.companyReport(from, asOf, true)).resolves.toMatchObject({
        newPayingShops: 1,
        payingShops: 2,
        mrrPoisha: 25000,
      });

      await database.pool.query(
        `update subscriptions set coupon_id=$2, coupon_ends_at='2052-03-15T00:00:00Z',
           current_period_start=$3, current_period_end='2054-01-15T00:00:00Z'
         where store_id=$1`,
        [free, coupon, periodEnd],
      );
      await expect(repository.companyReport(from, asOf, true)).resolves.toMatchObject({
        newPayingShops: 1,
        payingShops: 2,
        mrrPoisha: null,
      });
    } finally {
      await database.pool.query(
        'update subscriptions set coupon_id=null where store_id in ($1, $2)',
        [yearly, free],
      );
      await database.pool.query('delete from coupons where id=$1', [coupon]);
    }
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

  it('reports only retained sign-ups and first paid periods before the Dhaka month closes', async () => {
    const from = '2004-11-30T18:00:00Z';
    const until = '2004-12-31T18:00:00Z';
    const [first, renewal, sandbox, late, next] = await Promise.all(
      Array.from({ length: 5 }, () => shopWithRuns([])),
    );
    await database.pool.query('update stores set created_at=$1 where id=any($2::uuid[])', [
      from,
      [first, sandbox],
    ]);
    await database.pool.query('update stores set created_at=$1 where id=$2', [until, next]);
    for (const [shop, started, paid, isSandbox] of [
      [first, from, from, false],
      [first, '2004-12-12T18:00:00Z', '2004-12-12T18:00:00Z', false],
      [renewal, '2004-11-01T00:00:00Z', '2004-11-01T00:00:00Z', false],
      [renewal, from, from, false],
      [sandbox, from, from, true],
      [late, from, until, false],
      [next, until, until, false],
    ] as const) {
      const invoiceId = randomUUID();
      await database.pool.query(
        `insert into invoices (id, store_id, number, financial_year, lines, bill_to, subtotal_poisha,
          vat_rate_basis_points, vat_poisha, total_poisha, status, paid_at, purchase_kind, period_start, period_end)
         values ($1,$2,$3,'2004-05','[]','{}',100,0,0,100,'paid',$4,'subscription',$5,$5::timestamptz + interval '1 month')`,
        [invoiceId, shop, invoiceId, paid, started],
      );
      await database.pool.query(
        `insert into payment_intents (id, store_id, flow, purpose, gateway, amount_poisha, merchant_reference,
           status, verified_amount_poisha, expires_at, succeeded_at, is_sandbox, invoice_id)
         values (gen_random_uuid(),$1,'billing','subscription','nagad',100,$2,'succeeded',100,$3,$3,$4,$5)`,
        [shop, invoiceId, paid, isSandbox, invoiceId],
      );
    }
    const url = '/admin/company-reports?month=2004-12';
    const analyst = await staff('analyst');
    const response = await get(analyst, url);
    expect(response.statusCode, response.body).toBe(200);
    const basic = { month: '2004-12', until: new Date(until).toISOString(), signUps: 2 };
    expect(response.json()).toEqual({ ...basic, newPayingShops: 1 });
    expect((await get(await staff('support'), url)).json()).toEqual(basic);
    for (const month of ['2004-13', '9999-01']) {
      const invalid = await get(analyst, '/admin/company-reports?month=' + month);
      expect(invalid.statusCode, invalid.body).toBe(400);
      expect(invalid.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    }
  });

  it('scopes company reports to staff and limits basic roles to shop sign-ups', async () => {
    const url = '/admin/company-reports';
    const missingStaff = await app.inject({ method: 'GET', url });
    expect([401, 403]).toContain(missingStaff.statusCode);

    const analyst = await staff('analyst');
    const before = await get(analyst, url);
    expect(before.statusCode, before.body).toBe(200);
    await shopWithRuns([]);
    const report = await get(analyst, url);
    expect(report.statusCode, report.body).toBe(200);
    expect(report.json()).toEqual({
      month: expect.stringMatching(/^\d{4}-\d{2}$/),
      asOf: expect.any(String),
      signUps: before.json().signUps + 1,
      newPayingShops: expect.any(Number),
      mrrPoisha: expect.any(Number),
      payingShops: expect.any(Number),
      activeTrials: expect.any(Number),
    });

    for (const role of ['super_admin', 'finance', 'ops'] as const) {
      const full = await get(await staff(role), url);
      expect(full.statusCode, full.body).toBe(200);
      expect(full.json()).toEqual({ ...report.json(), asOf: expect.any(String) });
    }

    for (const role of ['support', 'trust_safety'] as const) {
      const basic = await get(await staff(role), url);
      expect(basic.statusCode, basic.body).toBe(200);
      expect(basic.json()).toEqual({
        month: report.json().month,
        asOf: expect.any(String),
        signUps: report.json().signUps,
      });
    }
    const write = await app.inject({ method: 'POST', url, headers: analyst });
    expect(write.statusCode, write.body).toBe(404);
  });

  it('keeps support out of both reads and rejects a malformed day', async () => {
    const support = await staff('support');
    expect((await get(support, '/admin/provider-health')).statusCode).toBe(403);
    expect((await get(support, '/admin/ai-cost')).statusCode).toBe(403);
    expect((await get(await staff('ops'), '/admin/ai-cost?day=tomorrow')).statusCode).toBe(400);
  });
});
