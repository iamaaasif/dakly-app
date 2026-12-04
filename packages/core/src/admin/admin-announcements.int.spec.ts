import 'reflect-metadata';
import { randomBytes, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { createDatabase } from '@dakly/db/client';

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
const planIds: string[] = [];
const route = '/admin/announcements';
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

function announcement() {
  const now = Date.now();
  return {
    kind: 'maintenance',
    display: 'banner',
    audience: { kind: 'all' },
    bangla: { title: 'রক্ষণাবেক্ষণ', body: 'ড্যাশবোর্ড সাময়িকভাবে বন্ধ থাকতে পারে।' },
    english: { title: 'Maintenance', body: 'The dashboard may be briefly unavailable.' },
    startsAt: new Date(now + 60_000).toISOString(),
    endsAt: new Date(now + 120_000).toISOString(),
    reason: 'Notify shops before maintenance',
  };
}

async function staff(role: StaffIdentity['role']) {
  const id = randomUUID();
  const email = `${id}@example.test`;
  staffIds.push(id);
  await database.pool.query(
    'insert into staff_users(id,name,email,role,access_subject,enrolled_at) values($1::uuid,$2,$3,$4,$1::text,now())',
    [id, 'রিনা', email, role],
  );
  const cookie = await app
    .get(StaffTransaction)
    .run(id, () => app.get(StaffSessionsService).issue({ id, name: 'রিনা', role }, '127.0.0.1'));
  const assertion = await new SignJWT({ email, type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'announcements' })
    .setIssuer('https://dakly-test.cloudflareaccess.com')
    .setAudience('staff-app')
    .setSubject(id)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  return {
    host: 'localhost:3010',
    origin: 'http://localhost:3010',
    cookie: `dakly_staff=${cookie}`,
    'cf-access-jwt-assertion': assertion,
  };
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
    JSON.stringify({
      keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'announcements' }],
    }),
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
  await database.pool.query(
    "delete from platform_settings where key like 'announcement:%' and updated_by_staff_id=any($1::uuid[])",
    [staffIds],
  );
  for (const table of ['staff_audit_log', 'staff_sessions'])
    await database.pool.query(`delete from ${table} where staff_user_id=any($1::uuid[])`, [
      staffIds,
    ]);
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [staffIds]);
  await database.pool.query('delete from plans where id=any($1::uuid[])', [planIds]);
  await database.pool.end();
  await app?.close();
  vi.unstubAllEnvs();
});

it('schedules, lists and cancels an announcement with one audit entry per change', async () => {
  const headers = await staff('ops');
  const input = announcement();
  const first = await app.inject({
    method: 'POST',
    url: route,
    headers,
    payload: input,
    remoteAddress: '2001:db8::1',
  });
  expect(first.statusCode, first.body).toBe(201);
  const saved = first.json();
  expect(saved).toMatchObject({ ...withoutReason(input), cancelledAt: null });

  const list = await app.inject({ method: 'GET', url: route, headers });
  expect(list.statusCode).toBe(200);
  expect(list.json().items).toContainEqual(saved);

  const cancel = () =>
    app.inject({
      method: 'POST',
      url: `${route}/${saved.id}/cancel`,
      headers,
      payload: { reason: 'Maintenance completed ahead of schedule' },
    });
  const [changed, replay] = await Promise.all([cancel(), cancel()]);
  expect(changed.statusCode, changed.body).toBe(201);
  expect(replay.json()).toEqual(changed.json());
  expect(changed.json().cancelledAt).toEqual(expect.any(String));

  const { rows } = await database.pool.query(
    'select action, reason, action_details from staff_audit_log where target_id=$1 order by id',
    [saved.id],
  );
  expect(rows).toEqual([
    {
      action: 'announcement.scheduled',
      reason: input.reason,
      action_details: { before: null, after: saved },
    },
    {
      action: 'announcement.cancelled',
      reason: 'Maintenance completed ahead of schedule',
      action_details: { before: saved, after: changed.json() },
    },
  ]);
});

it.each(['support', 'finance', 'analyst', 'trust_safety'] as const)(
  'denies listing and changes to %s staff',
  async (role) => {
    const headers = await staff(role);
    expect((await app.inject({ method: 'GET', url: route, headers })).statusCode).toBe(403);
    expect(
      (await app.inject({ method: 'POST', url: route, headers, payload: announcement() }))
        .statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: `${route}/${randomUUID()}/cancel`,
          headers,
          payload: { reason: 'Maintenance is cancelled' },
        })
      ).statusCode,
    ).toBe(403);
  },
);

function withoutReason({ reason: _reason, ...content }: ReturnType<typeof announcement>) {
  return content;
}

it('shows plan choices to announcement staff without exposing billing fields', async () => {
  const planId = randomUUID();
  const addonId = randomUUID();
  planIds.push(planId, addonId);
  await database.pool.query(
    "insert into plans(id,code,kind,name,monthly_price_poisha,yearly_price_poisha,limits) values($1,$3,'plan','Announcement plan',1200,12000,'{}'),($2,$4,'add_on','Announcement extension',100,1000,'{}')",
    [planId, addonId, 'plan_' + planId.slice(0, 8), 'addon_' + addonId.slice(0, 8)],
  );

  const list = (headers: Awaited<ReturnType<typeof staff>>) =>
    app.inject({ url: `${route}/plans`, headers });
  const result = await list(await staff('ops'));
  expect(result.statusCode, result.body).toBe(200);
  expect(result.json().plans).toContainEqual({ id: planId, name: 'Announcement plan' });
  expect(result.json().plans).not.toContainEqual(expect.objectContaining({ id: addonId }));
  expect((await list(await staff('support'))).statusCode).toBe(403);
});
