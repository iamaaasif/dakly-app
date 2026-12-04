import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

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
const issuer = 'https://dakly-test.cloudflareaccess.com';
const reason = ' Remove access following offboarding ';
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

async function staff(role: StaffIdentity['role'], enrolled = true) {
  const id = randomUUID();
  const email = `${id}@example.test`;
  const name = 'Staff lifecycle test';
  staffIds.push(id);
  await database.pool.query(
    'insert into staff_users(id,name,email,role,access_subject,enrolled_at) values($1,$2,$3,$4,$5,$6)',
    [id, name, email, role, enrolled ? id : null, enrolled ? new Date() : null],
  );
  const token = await app
    .get(StaffTransaction)
    .run(id, () => app.get(StaffSessionsService).issue({ id, name, role }, '127.0.0.1'));
  const assertion = await new SignJWT({ email, type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'staff-lifecycle' })
    .setIssuer(issuer)
    .setAudience('staff-app')
    .setSubject(id)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  return {
    id,
    headers: {
      host: 'localhost:3010',
      origin: 'http://localhost:3010',
      cookie: `dakly_staff=${token}`,
      'cf-access-jwt-assertion': assertion,
    },
  };
}

function disable(actor: Awaited<ReturnType<typeof staff>>, targetId: string, payload = { reason }) {
  return app.inject({
    method: 'POST',
    url: `/admin/staff/${targetId}/disable`,
    headers: actor.headers,
    payload,
  });
}

async function status(id: string) {
  const { rows } = await database.pool.query('select status from staff_users where id=$1', [id]);
  return rows[0]?.status;
}

async function audit(targetId: string) {
  const { rows } = await database.pool.query(
    "select staff_user_id, reason, action_details from staff_audit_log where action='staff.disabled' and target_id=$1",
    [targetId],
  );
  return rows;
}

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  vi.stubEnv('ADMIN_ORIGIN', 'http://localhost:3010');
  vi.stubEnv('WEB_ORIGINS', 'http://localhost:3000');
  vi.stubEnv('CLOUDFLARE_ACCESS_ISSUER', issuer);
  vi.stubEnv('CLOUDFLARE_ACCESS_AUDIENCE', 'staff-app');
  vi.stubEnv(
    'CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS',
    JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'staff-lifecycle' }] }),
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

afterEach(async () => {
  await database.pool.query('delete from staff_audit_log where staff_user_id=any($1::uuid[])', [
    staffIds,
  ]);
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [staffIds]);
  staffIds.length = 0;
});

afterAll(async () => {
  await database.pool.end();
  await app?.close();
  vi.unstubAllEnvs();
});

describe('Staff account disabling over Fastify and Postgres', () => {
  it('revokes the target session and records the transition and reason once', async () => {
    const actor = await staff('super_admin');
    const target = await staff('ops');

    const response = await disable(actor, target.id);
    expect(response.statusCode, response.body).toBe(204);
    expect(await status(target.id)).toBe('disabled');

    const sessions = await database.pool.query(
      'select revoked_at from staff_sessions where staff_user_id=$1',
      [target.id],
    );
    expect(sessions.rows).toEqual([{ revoked_at: expect.any(Date) }]);
    const rejected = await disable(target, actor.id);
    expect(rejected.statusCode).toBe(401);

    const repeated = await disable(actor, target.id, { reason: 'Retried after losing connection' });
    expect(repeated.statusCode, repeated.body).toBe(204);
    expect(await audit(target.id)).toEqual([
      {
        staff_user_id: actor.id,
        reason: reason.trim(),
        action_details: {
          before: { role: 'ops', status: 'active' },
          after: { role: 'ops', status: 'disabled' },
        },
      },
    ]);
  });

  it('requires a super admin, a valid reason, and an existing target', async () => {
    const actor = await staff('super_admin');
    const target = await staff('ops');
    expect((await disable(target, actor.id)).statusCode).toBe(403);
    expect((await disable(actor, target.id, { reason: ' ' })).statusCode).toBe(400);
    expect((await disable(actor, target.id, { reason: '𐐷'.repeat(5) })).statusCode).toBe(400);
    expect((await disable(actor, target.id, { reason: '\0'.repeat(10) })).statusCode).toBe(400);
    expect((await disable(actor, randomUUID())).statusCode).toBe(404);
    expect(await status(target.id)).toBe('active');
    expect(await audit(target.id)).toEqual([]);
    expect(await audit(actor.id)).toEqual([]);
  });

  it('protects the last enrolled super admin even if another has been provisioned', async () => {
    const actor = await staff('super_admin');
    await staff('super_admin', false);

    const response = await disable(actor, actor.id);
    expect(response.statusCode, response.body).toBe(409);
    expect(response.json()).toMatchObject({ error: { code: 'STAFF_LAST_SUPER_ADMIN' } });
    expect(await status(actor.id)).toBe('active');
    expect(await audit(actor.id)).toEqual([]);
  });

  it('checks the live session again after the guard when authorization changes', async () => {
    const actor = await staff('super_admin');
    const target = await staff('ops');
    const before = new Date(Date.now() - 60_000);
    await database.pool.query('update staff_sessions set last_seen_at=$2 where staff_user_id=$1', [
      actor.id,
      before,
    ]);
    const blocker = await database.pool.connect();
    let pending: ReturnType<typeof disable> | undefined;
    try {
      await blocker.query('begin');
      await blocker.query(
        "select pg_advisory_xact_lock(hashtextextended('staff-account-lifecycle', 0))",
      );
      pending = disable(actor, target.id);
      await vi.waitFor(async () => {
        const { rows } = await database.pool.query(
          'select last_seen_at from staff_sessions where staff_user_id=$1',
          [actor.id],
        );
        expect(rows[0].last_seen_at.getTime()).toBeGreaterThan(before.getTime());
      });
      await blocker.query('update staff_sessions set revoked_at=now() where staff_user_id=$1', [
        actor.id,
      ]);
      await blocker.query('commit');
    } finally {
      await blocker.query('rollback');
      blocker.release();
      await pending;
    }

    const response = await pending;
    expect(response?.statusCode, response?.body).toBe(403);
    expect(response?.json()).toMatchObject({ error: { code: 'STAFF_ACCOUNT_ACCESS_CHANGED' } });
    expect(await status(target.id)).toBe('active');
    expect(await audit(target.id)).toEqual([]);
  });

  it('keeps one active super admin when two try to disable each other concurrently', async () => {
    const first = await staff('super_admin');
    const second = await staff('super_admin');

    const responses = await Promise.all([disable(first, second.id), disable(second, first.id)]);
    expect(responses.map((response) => response.statusCode)).toContain(204);
    expect(responses.filter((response) => response.statusCode === 204)).toHaveLength(1);
    expect(responses.every((response) => [204, 401, 403].includes(response.statusCode))).toBe(true);
    expect([await status(first.id), await status(second.id)].sort()).toEqual([
      'active',
      'disabled',
    ]);
    expect([...(await audit(first.id)), ...(await audit(second.id))]).toHaveLength(1);
  });
});

describe('Staff role changes', () => {
  function changeRole(
    actor: Awaited<ReturnType<typeof staff>>,
    id: string,
    expectedRole: StaffIdentity['role'],
    role: StaffIdentity['role'],
  ) {
    return app.inject({
      method: 'POST',
      url: `/admin/staff/${id}/role`,
      headers: actor.headers,
      payload: { expectedRole, role, reason },
    });
  }

  it('audits the role transition, revokes the old session and refuses a stale edit', async () => {
    const actor = await staff('super_admin');
    const target = await staff('ops');
    expect((await changeRole(target, target.id, 'ops', 'super_admin')).statusCode).toBe(403);
    expect((await changeRole(actor, target.id, 'ops', 'support')).statusCode).toBe(204);
    expect((await changeRole(target, target.id, 'support', 'ops')).statusCode).toBe(401);
    expect((await changeRole(actor, target.id, 'ops', 'finance')).statusCode).toBe(409);
    const { rows } = await database.pool.query(
      "select action_details from staff_audit_log where action='staff.role_changed' and target_id=$1",
      [target.id],
    );
    expect(rows).toEqual([
      { action_details: { before: { role: 'ops' }, after: { role: 'support' } } },
    ]);
  });

  it('refuses to demote the last enrolled super admin', async () => {
    const actor = await staff('super_admin');
    await staff('super_admin', false);
    const response = await changeRole(actor, actor.id, 'super_admin', 'support');
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('STAFF_LAST_SUPER_ADMIN');
  });
});
