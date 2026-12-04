import 'reflect-metadata';

import { randomBytes, randomUUID } from 'node:crypto';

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
import { StaffSessionsService } from './staff-sessions.service';

class TestModule {}
Module({ imports: [DatabaseModule, AuthModule, AdminModule] })(TestModule);
const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
const ids: string[] = [];
const issuer = 'https://dakly-test.cloudflareaccess.com';
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

async function staff(role: StaffIdentity['role'], enrolled = true) {
  const id = randomUUID();
  const email = `${id}@example.test`;
  const name = 'Staff roster test';
  ids.push(id);
  await database.pool.query(
    'insert into staff_users(id,name,email,role,access_subject,enrolled_at) values($1,$2,$3,$4,$5,$6)',
    [id, name, email, role, enrolled ? id : null, enrolled ? new Date() : null],
  );
  const token = enrolled
    ? await app
        .get(StaffTransaction)
        .run(id, () => app.get(StaffSessionsService).issue({ id, name, role }, '127.0.0.1'))
    : '';
  const assertion = await new SignJWT({ email, type: 'app' })
    .setProtectedHeader({ alg: 'RS256', kid: 'staff-roster' })
    .setIssuer(issuer)
    .setAudience('staff-app')
    .setSubject(id)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(key);
  return {
    id,
    email,
    headers: {
      host: 'localhost:3010',
      cookie: `dakly_staff=${token}`,
      'cf-access-jwt-assertion': assertion,
    },
  };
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
    JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'staff-roster' }] }),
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
  await database.pool.query('delete from staff_audit_log where staff_user_id=any($1::uuid[])', [
    ids,
  ]);
  await database.pool.query('delete from staff_passkeys where staff_user_id=any($1::uuid[])', [
    ids,
  ]);
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [ids]);
  await database.pool.end();
  await app?.close();
  vi.unstubAllEnvs();
});

describe('Staff roster over Fastify and Postgres', () => {
  it('paginates only staff metadata and counts sessions that can still be used', async () => {
    const admin = await staff('super_admin');
    const operator = await staff('ops');
    const invite = await staff('support', false);
    await database.pool.query(
      "update staff_users set totp_secret_ciphertext=convert_to('test ciphertext','UTF8'),totp_key_version=1 where id=$1",
      [operator.id],
    );
    await database.pool.query(
      "insert into staff_passkeys(credential_id,staff_user_id,public_key,counter) values($1,$2,convert_to('test public key','UTF8'),0)",
      [randomUUID(), operator.id],
    );
    const now = Date.now();
    const seen = new Date(now);
    const later = new Date(now + 60 * 60_000);
    for (const dates of [
      [new Date(now - 35 * 60_000), later, null],
      [seen, new Date(now - 60_000), null],
      [seen, later, seen],
    ]) {
      await database.pool.query(
        'insert into staff_sessions(id,staff_user_id,token_hash,last_seen_at,expires_at,revoked_at) values($1,$2,$3,$4,$5,$6)',
        [randomUUID(), operator.id, randomBytes(32), ...dates],
      );
    }

    const list = await app.inject({ url: '/admin/staff', headers: admin.headers });
    expect(list.statusCode, list.body).toBe(200);
    expect(list.headers['cache-control']).toBe('no-store');
    expect(list.json().items).toContainEqual({
      id: operator.id,
      email: operator.email,
      name: 'Staff roster test',
      role: 'ops',
      status: 'active',
      enrolled: true,
      lastSignInAt: expect.any(String),
      methods: ['passkey', 'totp'],
      activeSessions: 1,
    });
    expect(list.json().items).toContainEqual({
      id: invite.id,
      email: invite.email,
      name: 'Staff roster test',
      role: 'support',
      status: 'active',
      enrolled: false,
      lastSignInAt: null,
      methods: [],
      activeSessions: 0,
    });

    const pageOne = await app.inject({ url: '/admin/staff?limit=1', headers: admin.headers });
    const { items, nextCursor } = pageOne.json();
    expect(items).toHaveLength(1);
    expect(nextCursor).toBe(items[0].id);
    const pageTwo = await app.inject({
      url: `/admin/staff?limit=1&cursor=${nextCursor}`,
      headers: admin.headers,
    });
    expect(pageTwo.json().items).toHaveLength(1);
    expect(pageTwo.json().items[0].id).not.toBe(items[0].id);
  });

  it('rejects staff without roster permission and invalid cursors', async () => {
    const ops = await staff('ops');
    expect((await app.inject({ url: '/admin/staff', headers: ops.headers })).statusCode).toBe(403);
    const admin = await staff('super_admin');
    const bad = await app.inject({ url: '/admin/staff?cursor=invalid', headers: admin.headers });
    expect(bad.statusCode).toBe(400);
  });
});
