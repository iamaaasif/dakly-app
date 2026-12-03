import 'reflect-metadata';

import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { createDatabase } from '@dakly/db/client';

import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../platform/database/database.module';
import { StaffTransaction } from '../platform/database/staff-transaction';
import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { createHttpServer } from '../platform/http/http-server';
import { registerSessionCookies } from '../platform/http/session-cookie';
import { AdminModule } from './admin.module';
import { StaffAuditService } from './staff-audit.service';
import { StaffSessionsService } from './staff-sessions.service';

class TestModule {}
Module({ imports: [DatabaseModule, AuthModule, AdminModule] })(TestModule);
const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [],
  staffIds: string[] = [];
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
const userIds: string[] = [];

async function staff(role: StaffIdentity['role'] = 'trust_safety', staffId = randomUUID()) {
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
    .setProtectedHeader({ alg: 'RS256', kid: 'abuse-reports' })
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
beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  vi.stubEnv('ADMIN_ORIGIN', 'http://localhost:3010');
  vi.stubEnv('WEB_ORIGINS', 'http://localhost:3000');
  vi.stubEnv('CLOUDFLARE_ACCESS_ISSUER', 'https://dakly-test.cloudflareaccess.com');
  vi.stubEnv('CLOUDFLARE_ACCESS_AUDIENCE', 'staff-app');
  vi.stubEnv(
    'CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS',
    JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'abuse-reports' }] }),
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

type Headers = Awaited<ReturnType<typeof staff>>;
const reason = 'Reviewed the complaint against the campaign records';
const warning = 'Stop sending campaign messages to people who opted out.';
const queue = '/admin/abuse-reports';
const reports = (storeId: string) => `/admin/stores/${storeId}/abuse-reports`;

async function shop() {
  const id = randomUUID();
  storeIds.push(id);
  await database.pool.query('insert into stores(id,name) values($1,$2)', [id, 'রিনার দোকান']);
  return id;
}

async function member(storeId: string, role: 'owner' | 'admin') {
  const id = randomUUID();
  userIds.push(id);
  await database.pool.query('insert into users(id,name,email) values($1,$2,$3)', [
    id,
    'রিনা',
    `${id}@example.test`,
  ]);
  await database.pool.query(
    "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,$3,'active')",
    [storeId, id, role],
  );
  return id;
}

async function seedReport(storeId: string, source = 'provider', category = 'spam') {
  const id = randomUUID();
  await database.pool.query(
    'insert into abuse_reports(id,store_id,source,category,description,evidence,created_at) values($1,$2,$3,$4,$5,$6,$7)',
    [
      id,
      storeId,
      source,
      category,
      'Campaign complaint',
      { internal: 'private evidence' },
      '2026-12-01',
    ],
  );
  return id;
}

function call(headers: Headers, url: string, payload?: object) {
  return app.inject({
    method: payload ? 'POST' : 'GET',
    url,
    headers,
    remoteAddress: `2001:db8:${randomInt(1, 65535).toString(16)}::1`,
    payload,
  });
}

const decide = (headers: Headers, storeId: string, id: string, input: object) =>
  call(headers, `${reports(storeId)}/${id}/resolve`, input);

async function audit(storeId: string) {
  return (
    await database.pool.query(
      'select action, target_id, reason from staff_audit_log where store_id=$1 order by action',
      [storeId],
    )
  ).rows;
}

afterAll(async () => {
  await app?.close();
  for (const table of [
    'abuse_reports',
    'audit_log',
    'notifications',
    'outbox_events',
    'kill_switches',
    'memberships',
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
  await database.pool.query('delete from stores where id=any($1::uuid[])', [storeIds]);
  await database.pool.query('delete from users where id=any($1::uuid[])', [userIds]);
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [staffIds]);
  await database.pool.end();
  vi.unstubAllEnvs();
});

describe('Staff abuse reports over Fastify and Postgres', () => {
  it('filters and pages reports with the same timestamp without exposing raw evidence', async () => {
    const safety = await staff();
    const storeId = await shop();
    const first = await seedReport(storeId);
    const second = await seedReport(storeId);
    await seedReport(storeId, 'customer');
    await seedReport(storeId, 'provider', 'fraud');
    await seedReport(await shop());
    const url = `${queue}?storeId=${storeId}&status=open&source=provider&category=spam&limit=1`;
    const one = await call(safety, url);
    expect(one.statusCode, one.body).toBe(200);
    const [earlier, later] = [first, second].sort();
    expect(one.json()).toMatchObject({ items: [{ id: later, storeId }], nextCursor: later });
    expect(one.json().items[0]).not.toHaveProperty('evidence');

    const two = await call(safety, `${url}&cursor=${one.json().nextCursor}`);
    expect(two.statusCode, two.body).toBe(200);
    expect(two.json()).toMatchObject({ items: [{ id: earlier }], nextCursor: null });
  });

  it('lets support file a staff report and dismisses it once with a note and audit', async () => {
    const support = await staff('support');
    const safety = await staff();
    const storeId = await shop();
    const created = await call(support, reports(storeId), {
      category: 'spam',
      description: reason,
    });
    expect(created.statusCode, created.body).toBe(201);
    const { id } = created.json();
    expect(created.json()).toMatchObject({ storeId, source: 'staff', status: 'open' });
    expect(created.json().reportedByStaffId).toEqual(expect.any(String));
    expect((await decide(support, storeId, id, { action: 'dismiss', reason })).statusCode).toBe(
      403,
    );
    const decisions = await Promise.all([
      decide(safety, storeId, id, { action: 'dismiss', reason }),
      decide(await staff('super_admin'), storeId, id, { action: 'dismiss', reason }),
    ]);
    expect(decisions.map((response) => response.statusCode).sort()).toEqual([200, 409]);
    expect(decisions.find((response) => response.statusCode === 200)?.json()).toMatchObject({
      status: 'dismissed',
      resolution: reason,
      handledByStaffId: expect.any(String),
      resolvedAt: expect.any(String),
    });
    expect(await audit(storeId)).toEqual([
      { action: 'abuse_report.dismissed', target_id: id, reason },
      { action: 'abuse_report.filed', target_id: id, reason },
    ]);
  });

  it('warns only the shop owner in the app and keeps the internal reason out of the notice', async () => {
    const safety = await staff();
    const storeId = await shop();
    const ownerId = await member(storeId, 'owner');
    await member(storeId, 'admin');
    await member(await shop(), 'owner');
    const id = await seedReport(storeId);
    const result = await decide(safety, storeId, id, {
      action: 'warn',
      reason,
      message: warning,
      confirmed: true,
    });
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json()).toMatchObject({ status: 'actioned', resolution: reason });
    expect(
      (
        await database.pool.query(
          'select store_id, user_id, body, category from notifications where dedupe_key=$1',
          [`abuse-warning:${id}`],
        )
      ).rows,
    ).toEqual([{ store_id: storeId, user_id: ownerId, body: warning, category: 'security' }]);
    expect(
      (await database.pool.query('select type from outbox_events where store_id=$1', [storeId]))
        .rows,
    ).toEqual([{ type: 'notification.created' }]);
    expect(await audit(storeId)).toEqual([
      { action: 'abuse_report.warned', target_id: id, reason },
    ]);
    expect(
      (
        await database.pool.query(
          'select action, entity_type, entity_id, reason from audit_log where store_id=$1',
          [storeId],
        )
      ).rows,
    ).toEqual([
      {
        action: 'abuse_report.warned',
        entity_type: 'store',
        entity_id: storeId,
        reason: null,
      },
    ]);
  });

  it.each(['missing', 'disabled'])(
    'keeps the report open when the shop owner is %s',
    async (owner) => {
      const storeId = await shop();
      if (owner === 'disabled') {
        const ownerId = await member(storeId, 'owner');
        await database.pool.query('update users set is_disabled=true where id=$1', [ownerId]);
      }
      const id = await seedReport(storeId);
      const result = await decide(await staff(), storeId, id, {
        action: 'warn',
        reason,
        message: warning,
        confirmed: true,
      });
      expect(result.statusCode, result.body).toBe(409);
      expect(await audit(storeId)).toEqual([]);
      expect(
        (await database.pool.query('select status from abuse_reports where id=$1', [id])).rows,
      ).toEqual([{ status: 'open' }]);
    },
  );

  it('pauses campaign sending only for the reported shop through ADM-5', async () => {
    const safety = await staff();
    const storeId = await shop();
    const id = await seedReport(storeId);
    const result = await decide(safety, storeId, id, {
      action: 'pause_sending',
      reason,
      confirmed: true,
    });
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().status).toBe('actioned');
    expect(
      (
        await database.pool.query('select store_id, feature from kill_switches where reason=$1', [
          reason,
        ])
      ).rows,
    ).toEqual([{ store_id: storeId, feature: 'campaign_sending' }]);
    expect((await audit(storeId)).map((entry) => entry.action)).toEqual([
      'abuse_report.sending_paused',
      'kill_switch.paused',
    ]);
    const otherReport = await seedReport(storeId);
    const rejected = await decide(safety, storeId, otherReport, {
      action: 'pause_sending',
      reason,
      confirmed: true,
    });
    expect(rejected.statusCode, rejected.body).toBe(409);
    expect((await audit(storeId)).map((entry) => entry.action)).toEqual([
      'abuse_report.sending_paused',
      'kill_switch.paused',
    ]);
    expect(
      (await database.pool.query('select status from abuse_reports where id=$1', [otherReport]))
        .rows,
    ).toEqual([{ status: 'open' }]);
  });

  it('suspends the reported shop through ADM-7 and leaves the other shop active', async () => {
    const safety = await staff();
    const storeId = await shop();
    const other = await shop();
    const id = await seedReport(storeId, 'provider', 'fraud');
    const input = { action: 'suspend', reason, confirmed: true };
    expect((await decide(safety, other, id, input)).statusCode).toBe(404);
    expect((await decide(safety, other, randomUUID(), input)).statusCode).toBe(404);
    const result = await decide(safety, storeId, id, input);
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().status).toBe('actioned');
    const { rows } = await database.pool.query(
      'select id, status, suspended_reason from stores where id=any($1::uuid[])',
      [[storeId, other]],
    );
    expect(rows).toEqual(
      expect.arrayContaining([
        { id: storeId, status: 'suspended', suspended_reason: reason },
        { id: other, status: 'active', suspended_reason: null },
      ]),
    );
    expect(await audit(other)).toEqual([]);
    expect((await audit(storeId)).map((entry) => entry.action)).toEqual([
      'abuse_report.shop_suspended',
      'store.suspended',
    ]);
  });

  it('rejects staff writes when the staff member belongs to the shop', async () => {
    const storeId = await shop();
    const owner = await member(storeId, 'owner');
    const staffId = randomUUID();
    const safety = await staff('trust_safety', staffId);
    await database.pool.query(
      'insert into staff_user_links(id,staff_user_id,user_id) values(gen_random_uuid(),$1,$2)',
      [staffId, owner],
    );
    const id = await seedReport(storeId);
    const filed = await call(safety, reports(storeId), { category: 'spam', description: reason });
    const resolved = await decide(safety, storeId, id, { action: 'dismiss', reason });
    for (const response of [filed, resolved]) {
      expect(response.statusCode, response.body).toBe(403);
      expect(response.json().error.code).toBe('SUPPORT_DENIED');
    }
    expect(await audit(storeId)).toEqual([]);
    expect(
      (
        await database.pool.query('select id, status from abuse_reports where store_id=$1', [
          storeId,
        ])
      ).rows,
    ).toEqual([{ id, status: 'open' }]);
  });

  it('keeps reports from deleted shops available for dismissal', async () => {
    const storeId = await shop();
    const id = await seedReport(storeId);
    await database.pool.query('delete from stores where id=$1', [storeId]);
    const safety = await staff();
    const page = await call(safety, `${queue}?storeId=${storeId}`);
    expect(page.statusCode, page.body).toBe(200);
    expect(page.json()).toMatchObject({ items: [{ id, status: 'open' }] });
    const response = await decide(safety, storeId, id, { action: 'dismiss', reason });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json().status).toBe('dismissed');
    expect(await audit(storeId)).toEqual([
      { action: 'abuse_report.dismissed', target_id: id, reason },
    ]);
    expect(
      (await call(safety, reports(storeId), { category: 'spam', description: reason })).statusCode,
    ).toBe(404);
  });

  it('keeps the report open and sends no warning when the audit write fails', async () => {
    const storeId = await shop();
    const id = await seedReport(storeId);
    const safety = await staff();
    await member(storeId, 'owner');
    const auditWrite = vi
      .spyOn(app.get(StaffAuditService), 'recordForStore')
      .mockRejectedValueOnce(new Error('Audit unavailable'));
    try {
      const response = await decide(safety, storeId, id, {
        action: 'warn',
        reason,
        message: warning,
        confirmed: true,
      });
      expect(response.statusCode, response.body).toBe(500);
    } finally {
      auditWrite.mockRestore();
    }
    expect(
      (await database.pool.query('select status from abuse_reports where id=$1', [id])).rows,
    ).toEqual([{ status: 'open' }]);
    expect(
      (await database.pool.query('select id from notifications where store_id=$1', [storeId])).rows,
    ).toEqual([]);
    expect(await audit(storeId)).toEqual([]);
  });

  it('rejects missing confirmation, unauthorized staff and shop requests', async () => {
    const storeId = await shop();
    const id = await seedReport(storeId);
    const input = { action: 'suspend', reason };
    const safety = await staff();
    const analyst = await staff('analyst');
    expect((await decide(safety, storeId, id, input)).statusCode).toBe(400);
    expect(
      (await call(safety, reports(storeId), { category: 'spam', description: 'short' })).statusCode,
    ).toBe(400);
    expect(
      (await call(analyst, reports(storeId), { category: 'spam', description: reason })).statusCode,
    ).toBe(403);
    expect((await call(analyst, queue)).statusCode).toBe(403);
    const shopRequest = await app.inject({ url: queue, headers: { host: 'localhost:3000' } });
    expect(shopRequest.statusCode).toBe(403);
    expect(shopRequest.json().error.code).toBe('STAFF_ACCESS_REQUIRED');
    expect(await audit(storeId)).toEqual([]);
  });
});
