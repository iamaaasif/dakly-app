import 'reflect-metadata';

import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { AiCreditsService } from '../ai-credits/ai-credits.service';
import { AuthModule } from '../auth/auth.module';
import { BillingService } from '../billing/billing.service';
import { BillingPaymentStartService } from '../payments/billing-payment-start.service';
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
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

async function staff(role: 'finance' | 'ops' | 'super_admin' | 'analyst' = 'finance') {
  const staffId = randomUUID(),
    email = `${staffId}@example.test`;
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
    .setProtectedHeader({ alg: 'RS256', kid: 'plan-catalogue' })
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

const change = {
  name: 'Starter',
  trialDays: 7,
  monthlyPricePoisha: 159000,
  yearlyPricePoisha: 1590000,
  limits: { customers: 2500, seats: 2, ai_conversation: 300, ai_content: 100, ai_ask: 100 },
  isPublic: true,
  reason: 'Q1 price confirmed with finance',
  confirmed: true,
};

function request(headers: Headers, method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) {
  return app.inject({
    method,
    url,
    headers,
    remoteAddress: `2001:db8:${randomInt(1, 65535).toString(16)}::1`,
    payload,
  });
}

let starterBeforeTests: Awaited<ReturnType<typeof starter>>;

async function starter() {
  const rows = await database.pool.query(
    "select name, trial_days, monthly_price_poisha, yearly_price_poisha, limits, updated_at from plans where code='starter'",
  );
  return rows.rows[0] as {
    name: string;
    trial_days: number;
    monthly_price_poisha: string;
    yearly_price_poisha: string;
    updated_at: Date;
    limits: Record<string, number>;
  };
}

beforeAll(async () => {
  starterBeforeTests = await starter();
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  vi.stubEnv('ADMIN_ORIGIN', 'http://localhost:3010');
  vi.stubEnv('WEB_ORIGINS', 'http://localhost:3000');
  vi.stubEnv('CLOUDFLARE_ACCESS_ISSUER', 'https://dakly-test.cloudflareaccess.com');
  vi.stubEnv('CLOUDFLARE_ACCESS_AUDIENCE', 'staff-app');
  vi.stubEnv(
    'CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS',
    JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'plan-catalogue' }] }),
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
  if (starterBeforeTests) {
    const snapshot = starterBeforeTests;
    await database.pool.query(
      `update plans set name=$1, trial_days=$2, monthly_price_poisha=$3, yearly_price_poisha=$4,
       limits=$5, updated_at=$6 where code='starter'`,
      [
        snapshot.name,
        snapshot.trial_days,
        snapshot.monthly_price_poisha,
        snapshot.yearly_price_poisha,
        snapshot.limits,
        snapshot.updated_at,
      ],
    );
  }
  await database.pool.query(
    "delete from platform_settings where updated_by_staff_id=any($1::uuid[]) and key like 'ai_credit_pack_price:%'",
    [staffIds],
  );
  await database.pool.query('delete from staff_audit_log where staff_user_id=any($1::uuid[])', [
    staffIds,
  ]);
  await database.pool.query('delete from staff_sessions where staff_user_id=any($1::uuid[])', [
    staffIds,
  ]);
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [staffIds]);
  await database.pool.end();
  await app?.close();
  vi.unstubAllEnvs();
});

describe('Staff plan catalogue over Fastify and Postgres', () => {
  it('lets finance change a plan and writes the audit row with the new values', async () => {
    const headers = await staff();

    const saved = await request(headers, 'PUT', '/admin/plans/starter', change);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(await starter()).toMatchObject({ trial_days: 7, monthly_price_poisha: '159000' });
    const audit = await database.pool.query(
      "select reason, action_details from staff_audit_log where action='plan.updated' and reason=$1",
      [change.reason],
    );
    expect(audit.rows[0].action_details).toMatchObject({ code: 'starter', trialDays: 7 });

    const list = await request(headers, 'GET', '/admin/plans');
    expect(list.json().plans.map((plan: { code: string }) => plan.code)).toContain('starter');
  });

  it('adds and removes an allowance, and records the old limits in the audit row', async () => {
    const headers = await staff();
    const kept = Object.fromEntries(
      Object.entries(change.limits).filter(([name]) => name !== 'ai_content'),
    );
    const reason = 'Add reels allowance, drop content drafts';
    const response = await request(headers, 'PUT', '/admin/plans/starter', {
      ...change,
      limits: { ...kept, reels: 5 },
      reason,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect((await starter()).limits).toEqual({ ...kept, reels: 5 });
    const audit = await database.pool.query(
      "select action_details from staff_audit_log where action='plan.updated' and reason=$1",
      [reason],
    );
    expect(audit.rows[0].action_details.previousLimits).toHaveProperty('ai_content');
    const badName = await request(headers, 'PUT', '/admin/plans/starter', {
      ...change,
      limits: { 'Bad Name': 1 },
    });
    expect(badName.statusCode).toBe(400);
  });

  it('creates a plan, refuses a duplicate code, then retires it', async () => {
    const headers = await staff();
    const code = `promo_${randomInt(1000, 9999)}`;
    const created = await request(headers, 'POST', '/admin/plans', { ...change, code });
    expect(created.statusCode, created.body).toBe(201);
    expect(created.json()).toMatchObject({ code, retiredAt: null });
    const audit = await database.pool.query(
      "select 1 from staff_audit_log where action='plan.created' and action_details->>'code'=$1",
      [code],
    );
    expect(audit.rowCount).toBe(1);
    expect((await request(headers, 'POST', '/admin/plans', { ...change, code })).statusCode).toBe(
      409,
    );

    const retire = { reason: 'Campaign ended, plan closed', confirmed: true };
    const retired = await request(headers, 'POST', `/admin/plans/${code}/retire`, retire);
    expect(retired.statusCode, retired.body).toBe(201);
    expect(retired.json()).toMatchObject({ isPublic: false });
    expect(retired.json().retiredAt).not.toBeNull();
    expect((await request(headers, 'PUT', `/admin/plans/${code}`, change)).statusCode).toBe(409);
    expect((await request(headers, 'POST', `/admin/plans/${code}/retire`, retire)).statusCode).toBe(
      409,
    );
    await database.pool.query('delete from plans where code=$1', [code]);
  });

  it('refuses a missing confirmation, an unknown plan and the wrong role', async () => {
    const finance = await staff();
    const noConfirm = await request(finance, 'PUT', '/admin/plans/starter', {
      ...change,
      confirmed: false,
    });
    expect(noConfirm.statusCode).toBe(400);
    const unknown = await request(finance, 'PUT', '/admin/plans/nothing', change);
    expect(unknown.statusCode).toBe(404);
    const ops = await staff('ops');
    expect((await request(ops, 'PUT', '/admin/plans/starter', change)).statusCode).toBe(403);
    expect((await request(ops, 'GET', '/admin/plans')).statusCode).toBe(403);
    expect(
      (await request(ops, 'POST', '/admin/plans', { ...change, code: 'nope' })).statusCode,
    ).toBe(403);
  });

  it('lets an analyst read the catalogue but not change it', async () => {
    const analyst = await staff('analyst');
    expect((await request(analyst, 'GET', '/admin/plans')).statusCode).toBe(200);
    expect((await request(analyst, 'PUT', '/admin/plans/starter', change)).statusCode).toBe(403);
  });
});

describe('Staff AI pricing editor', () => {
  const packUrl = '/admin/pricing/packs/pack-1000';
  const allowanceUrl = '/admin/plans/starter/ai-credits';
  const confirmation = { reason: 'Apply the approved AI catalogue pricing', confirmed: true };

  it('sets just the plan AI allowance and returns it in both staff catalogues', async () => {
    const finance = await staff();
    const analyst = await staff('analyst');
    const before = await starter();
    const result = await request(finance, 'PUT', allowanceUrl, {
      ...confirmation,
      aiCredits: 725,
    });
    expect(result.statusCode, result.body).toBe(200);
    expect(await starter()).toEqual({
      ...before,
      limits: { ...before.limits, ai_credits: 725 },
      updated_at: expect.any(Date),
    });
    const pricing = await request(analyst, 'GET', '/admin/pricing');
    expect(pricing.statusCode, pricing.body).toBe(200);
    expect(pricing.json().plans).toContainEqual(
      expect.objectContaining({
        code: 'starter',
        aiCredits: 725,
        monthlyPricePoisha: Number(before.monthly_price_poisha),
      }),
    );
    expect(pricing.json().cycles).toContainEqual({
      cycle: 'quarterly',
      months: 3,
      discountPercent: 10,
    });
    expect(pricing.json().creditWeights).toContainEqual({ unit: 'ai_content', credits: 5 });
    expect(await app.get(BillingService).catalogue()).toContainEqual(
      expect.objectContaining({ code: 'starter', limits: { ...before.limits, ai_credits: 725 } }),
    );
    const audit = await database.pool.query(
      "select action_details from staff_audit_log where action='plan.updated' and reason=$1",
      [confirmation.reason],
    );
    expect(audit.rows[0].action_details).toMatchObject({
      previousLimits: before.limits,
      limits: { ...before.limits, ai_credits: 725 },
    });
  });

  it('uses the same edited price for staff, shops and new quotes', async () => {
    const finance = await staff('super_admin');
    const service = app.get(AiCreditsService);
    const store = randomUUID();
    const oldPrice = 40_000;
    const newPrice = 42_550;
    const startPayment = vi
      .spyOn(app.get(BillingPaymentStartService), 'start')
      .mockResolvedValue('https://nagad.test/pay');
    await database.pool.query("insert into stores (id, name) values ($1, 'ADM-15 fixture')", [
      store,
    ]);
    try {
      const oldQuote = await service.quote(store, { packId: 'pack-1000' });
      expect(oldQuote.totalPoisha).toBe(oldPrice);
      const result = await request(finance, 'PUT', packUrl, {
        ...confirmation,
        pricePoisha: newPrice,
      });
      expect(result.statusCode, result.body).toBe(200);
      const packs = (await service.listPacks()).packs;
      const pricing = await request(finance, 'GET', '/admin/pricing');
      expect(pricing.json().aiTopUp.packs).toEqual(packs);
      expect(packs[0]).toMatchObject({ id: 'pack-1000', credits: 1000, pricePoisha: newPrice });
      expect(packs[1]).toMatchObject({ id: 'pack-5000', pricePoisha: 185_000 });
      expect(await service.quote(store, { packId: 'pack-1000' })).toMatchObject({
        totalPoisha: newPrice,
      });
      expect(await service.quote(store, { amountPoisha: 20_000 })).toMatchObject({
        totalPoisha: 20_000,
        credits: 500,
      });
      expect(
        await service.startPurchase(store, { quoteId: oldQuote.quoteId, gateway: 'nagad' }),
      ).toMatchObject({ totalPoisha: oldPrice, credits: 1000 });
      const audit = await database.pool.query(
        "select action_details from staff_audit_log where action='ai_credit_pack.price_changed' and reason=$1",
        [confirmation.reason],
      );
      expect(audit.rows[0].action_details).toMatchObject({
        packId: 'pack-1000',
        previousPricePoisha: oldPrice,
        pricePoisha: newPrice,
      });
    } finally {
      startPayment.mockRestore();
      await database.pool.query('delete from ai_credit_purchases where store_id=$1', [store]);
      await database.pool.query('delete from ai_credit_quotes where store_id=$1', [store]);
      await database.pool.query('delete from outbox_events where store_id=$1', [store]);
      await database.pool.query('delete from payment_events where store_id=$1', [store]);
      await database.pool.query('delete from payment_intents where store_id=$1', [store]);
      await database.pool.query('delete from stores where id=$1', [store]);
    }
  });

  it('makes a saved AI allowance available to shops on the plan in the current period', async () => {
    const finance = await staff();
    const store = randomUUID();
    const billing = app.get(BillingService);
    await database.pool.query(
      "insert into stores (id, name) values ($1, 'Current allowance fixture')",
      [store],
    );
    try {
      await database.pool.query(
        `insert into subscriptions
         (id, store_id, plan_id, status, current_period_price_poisha, current_period_start, current_period_end)
         select $2, $1, id, 'active', 149000, now() - interval '1 day', now() + interval '1 day'
         from plans where code='starter'`,
        [store, randomUUID()],
      );
      const saved = await request(finance, 'PUT', allowanceUrl, { ...confirmation, aiCredits: 0 });
      expect(saved.statusCode, saved.body).toBe(200);
      expect(await billing.currentAllowance(store, 'ai_credits')).toMatchObject({ allowance: 0 });
    } finally {
      await database.pool.query('delete from subscriptions where store_id=$1', [store]);
      await database.pool.query('delete from stores where id=$1', [store]);
    }
  });

  it('rejects a stale full plan form after the AI allowance changes', async () => {
    const finance = await staff();
    const before = await starter();
    const oldAllowance = before.limits.ai_credits ?? null;
    const aiCredits = (oldAllowance ?? 0) + 50;
    const saved = await request(finance, 'PUT', allowanceUrl, { ...confirmation, aiCredits });
    expect(saved.statusCode, saved.body).toBe(200);
    const stale = await request(finance, 'PUT', '/admin/plans/starter', {
      ...change,
      expectedAiCredits: oldAllowance,
      name: 'Starter from the earlier form',
      limits: before.limits,
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json().error.code).toBe('PLAN_ALLOWANCE_CHANGED');
    expect(await starter()).toMatchObject({
      name: before.name,
      limits: { ...before.limits, ai_credits: aiCredits },
    });

    const fresh = await request(finance, 'PUT', '/admin/plans/starter', {
      ...change,
      expectedAiCredits: aiCredits,
      name: 'Starter from the refreshed form',
      limits: { ...before.limits, ai_credits: aiCredits },
    });
    expect(fresh.statusCode, fresh.body).toBe(200);
    expect(fresh.json().limits.ai_credits).toBe(aiCredits);
  });

  it('leaves prices and plans as they were when the audit insert fails', async () => {
    await staff();
    const credits = app.get(AiCreditsService);
    const billing = app.get(BillingService);
    const beforePacks = await credits.listPacks();
    const beforePlan = await starter();
    const rejectedAudit = {
      auditId: randomUUID(),
      staffUserId: staffIds.at(-1)!,
      ip: 'invalid-ip',
    };

    await expect(
      credits.updatePackPrice({
        ...rejectedAudit,
        packId: 'pack-5000',
        change: { ...confirmation, pricePoisha: 192_500 },
      }),
    ).rejects.toThrow(/insert into "staff_audit_log"/);
    await expect(
      billing.updatePlan({
        ...rejectedAudit,
        code: 'starter',
        change: { ...confirmation, aiCredits: 777 },
      }),
    ).rejects.toThrow(/insert into "staff_audit_log"/);

    expect(await credits.listPacks()).toEqual(beforePacks);
    expect(await starter()).toEqual(beforePlan);
  });

  it('rejects edits from analysts and validates confirmation and values', async () => {
    const analyst = await staff('analyst');
    const finance = await staff();
    for (const [url, value] of [
      [packUrl, { pricePoisha: 0 }],
      [allowanceUrl, { aiCredits: -1 }],
    ] as const) {
      const denied = await request(analyst, 'PUT', url, { ...confirmation, ...value });
      expect(denied.statusCode, denied.body).toBe(403);
      const invalid = await request(finance, 'PUT', url, { ...confirmation, ...value });
      expect(invalid.statusCode, invalid.body).toBe(400);
    }
    const invalid = await request(finance, 'PUT', packUrl, {
      pricePoisha: 42_550,
      reason: 'short',
    });
    expect(invalid.statusCode, invalid.body).toBe(400);
    const unknown = await request(finance, 'PUT', '/admin/pricing/packs/does-not-exist', {
      ...confirmation,
      pricePoisha: 42_550,
    });
    expect(unknown.statusCode, unknown.body).toBe(404);
  });
});
