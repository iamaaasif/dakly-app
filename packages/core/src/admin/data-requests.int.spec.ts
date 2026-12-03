import 'reflect-metadata';

import { randomBytes, randomInt, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { StaffIdentity } from '@dakly/contracts/staff-auth';
import { createDatabase } from '@dakly/db/client';

import { AiModule } from '../ai/ai.module';
import { AiService } from '../ai/ai.service';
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
Module({ imports: [DatabaseModule, AuthModule, AdminModule, AiModule] })(TestModule);
const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [],
  staffIds: string[] = [];
let app: NestFastifyApplication;
let key: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

async function fixture(role: StaffIdentity['role'] = 'support') {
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
    .setProtectedHeader({ alg: 'RS256', kid: 'data-requests' })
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
const reason = 'Checked the owner against the trade licence';
const proof = 'Owner confirmed receipt by phone on the registered number';
const evidence = 'Called the registered phone and matched the trade licence';

async function request(storeId: string, kind: string, contactId?: string) {
  const id = randomUUID();
  await database.pool.query(
    `insert into data_requests (id, store_id, kind, contact_id, due_at)
     values ($1,$2,$3,$4, now() + interval '30 days')`,
    [id, storeId, kind, contactId ?? null],
  );
  return id;
}
function call(f: Fixture, url: string, payload: object | undefined, method = 'POST') {
  return app.inject({
    method: method as 'POST',
    url,
    headers: f.headers,
    remoteAddress: `2001:db8:${randomInt(1, 65535).toString(16)}::1`,
    payload,
  });
}
const act = (f: Fixture, id: string, step: string, payload: object) =>
  call(f, `/admin/data-requests/${id}/${step}`, payload);
const claim = (f: Fixture, id: string) => act(f, id, 'claim', { reason });
const complete = (f: Fixture, id: string) =>
  act(f, id, 'complete', {
    identityEvidence: evidence,
    completionProof: proof,
    retentionException: 'Invoices kept for tax',
    reason,
    confirmed: true,
  });
const status = async (id: string) =>
  (await database.pool.query('select * from data_requests where id=$1', [id])).rows[0];
const storeStatus = async (storeId: string) =>
  (await database.pool.query('select status from stores where id=$1', [storeId])).rows[0].status;
const auditActions = async (storeId: string) =>
  (
    await database.pool.query(
      'select action from staff_audit_log where store_id=$1 order by created_at',
      [storeId],
    )
  ).rows.map((row) => row.action);
const errorCode = (response: { json: () => { error: { code: string } } }) =>
  response.json().error.code;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256');
  key = pair.privateKey;
  vi.stubEnv('ADMIN_ORIGIN', 'http://localhost:3010');
  vi.stubEnv('WEB_ORIGINS', 'http://localhost:3000');
  vi.stubEnv('CLOUDFLARE_ACCESS_ISSUER', 'https://dakly-test.cloudflareaccess.com');
  vi.stubEnv('CLOUDFLARE_ACCESS_AUDIENCE', 'staff-app');
  vi.stubEnv(
    'CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS',
    JSON.stringify({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'data-requests' }] }),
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
  await database.pool.query('delete from data_requests where store_id=any($1::uuid[])', [storeIds]);
  for (const table of ['audit_log', 'subscriptions', 'contacts'])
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
  await database.pool.query('delete from staff_users where id=any($1::uuid[])', [staffIds]);
  await database.pool.end();
  await app?.close();
  vi.unstubAllEnvs();
});

describe('Staff handling of data requests over Fastify and Postgres', () => {
  it('lists open requests across shops with the shop name, oldest due first', async () => {
    const f = await fixture();
    const id = await request(f.storeId, 'store_export');
    const response = await call(f, '/admin/data-requests', undefined, 'GET');
    expect(response.statusCode).toBe(200);
    const found = response.json().requests.find((entry: { id: string }) => entry.id === id);
    expect(found).toMatchObject({ storeName: 'রিনার দোকান', kind: 'store_export', status: 'open' });
  });

  it('claims, then completes an export with the identity check and proof saved', async () => {
    const f = await fixture();
    const id = await request(f.storeId, 'store_export');
    expect((await claim(f, id)).statusCode).toBe(204);
    expect((await complete(f, id)).statusCode).toBe(204);
    expect(await status(id)).toMatchObject({
      status: 'done',
      handled_by_staff_id: f.staffId,
      identity_evidence: evidence,
      retention_exception: 'Invoices kept for tax',
      completion_proof: proof,
    });
    expect(await auditActions(f.storeId)).toEqual([
      'data_request.claimed',
      'data_request.completed',
    ]);
  });

  it('refuses to finish a request nobody claimed or that another person claimed', async () => {
    const f = await fixture();
    const other = await fixture();
    const id = await request(f.storeId, 'store_export');
    expect(errorCode(await complete(f, id))).toBe('DATA_REQUEST_NOT_OPEN');
    await claim(f, id);
    expect(errorCode(await claim(f, id))).toBe('DATA_REQUEST_NOT_OPEN');
    // The other person works at another shop, so the store check passes and the owner check fails.
    const response = await act(other, id, 'reject', { reason });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response)).toBe('DATA_REQUEST_NOT_YOURS');
    expect((await status(id)).status).toBe('in_progress');
  });

  it('rejects with the reason kept', async () => {
    const f = await fixture();
    const id = await request(f.storeId, 'store_export');
    await claim(f, id);
    expect((await act(f, id, 'reject', { reason })).statusCode).toBe(204);
    expect(await status(id)).toMatchObject({ status: 'rejected', note: reason });
  });

  it('erases the customer when a customer deletion is completed', async () => {
    const f = await fixture();
    const contactId = randomUUID();
    await database.pool.query(
      `insert into contacts (id,store_id,name,phone,source,kind) values ($1,$2,'রিনা','01710000001','manual','customer')`,
      [contactId, f.storeId],
    );
    const id = await request(f.storeId, 'contact_delete', contactId);
    await claim(f, id);
    expect((await complete(f, id)).statusCode).toBe(204);
    const left = await database.pool.query('select 1 from contacts where id=$1', [contactId]);
    expect(left.rowCount).toBe(0);
    expect((await status(id)).status).toBe('done');
  });

  it('closes the store for a store deletion, but only for a super admin', async () => {
    const support = await fixture('support');
    const forbidden = await request(support.storeId, 'store_delete');
    await claim(support, forbidden);
    expect(errorCode(await complete(support, forbidden))).toBe('SUPPORT_DENIED');
    expect((await status(forbidden)).status).toBe('in_progress');
    expect(await storeStatus(support.storeId)).toBe('active');

    const admin = await fixture('super_admin');
    const id = await request(admin.storeId, 'store_delete');
    await claim(admin, id);
    expect((await complete(admin, id)).statusCode).toBe(204);
    expect(await storeStatus(admin.storeId)).toBe('closing');
    expect((await status(id)).status).toBe('done');
  });

  it('turns away finance staff', async () => {
    const f = await fixture('finance');
    const response = await call(f, '/admin/data-requests', undefined, 'GET');
    expect(response.statusCode).toBe(403);
  });
});

describe('Staff reopening of a closing store', () => {
  const reopen = (f: Fixture, confirmed = true) =>
    call(f, `/admin/stores/${f.storeId}/reopen`, { reason, confirmed });

  it('undoes a closure and writes the staff audit row', async () => {
    const f = await fixture('support');
    await database.pool.query(
      "update stores set status='closing', delete_after = now() + interval '10 days' where id=$1",
      [f.storeId],
    );
    const response = await reopen(f);
    expect(response.statusCode).toBe(201);
    expect(response.json()).toEqual({ status: 'active', deleteAfter: null });
    expect(await storeStatus(f.storeId)).toBe('active');
    expect(await auditActions(f.storeId)).toEqual(['store.reopened']);
  });

  it('refuses a store that is not closing, or a missing confirmation', async () => {
    const f = await fixture('support');
    expect(errorCode(await reopen(f))).toBe('STORE_REOPEN_NOT_ALLOWED');
    expect((await reopen(f, false)).statusCode).toBe(400);
  });

  it('turns away finance staff', async () => {
    const f = await fixture('finance');
    expect((await reopen(f)).statusCode).toBe(403);
  });
});

describe('Staff suspension of a store', () => {
  const change = (
    f: Fixture,
    action: 'suspend' | 'unsuspend',
    payload: object = {
      reason,
      confirmed: true,
    },
  ) => call(f, `/admin/stores/${f.storeId}/${action}`, payload);

  it('suspends and unsuspends a store as trust and safety staff, with an audit for each change', async () => {
    const f = await fixture('trust_safety');
    const other = await fixture();
    const suspended = await change(f, 'suspend');
    expect(suspended.statusCode).toBe(201);
    expect(suspended.json()).toEqual({ status: 'suspended', suspendedReason: reason });
    expect(await storeStatus(f.storeId)).toBe('suspended');
    expect(await storeStatus(other.storeId)).toBe('active');
    expect(await auditActions(f.storeId)).toEqual(['store.suspended']);

    const unsuspended = await change(f, 'unsuspend');
    expect(unsuspended.statusCode).toBe(201);
    expect(unsuspended.json()).toEqual({ status: 'active', suspendedReason: null });
    expect(await storeStatus(f.storeId)).toBe('active');
    expect(await auditActions(f.storeId)).toEqual(['store.suspended', 'store.unsuspended']);
  });

  it('requires a reason and confirmation and rejects an attempted store override', async () => {
    const f = await fixture('super_admin');
    const other = await fixture();
    for (const payload of [
      { reason: 'short', confirmed: true },
      { reason, confirmed: false },
      { reason, confirmed: true, storeId: other.storeId },
    ]) {
      expect((await change(f, 'suspend', payload)).statusCode).toBe(400);
    }
    expect(await storeStatus(f.storeId)).toBe('active');
    expect(await storeStatus(other.storeId)).toBe('active');
    expect(await auditActions(f.storeId)).toEqual([]);
  });

  it.each(['support', 'finance', 'ops', 'analyst'] as const)(
    'turns away %s staff',
    async (role) => {
      const f = await fixture(role);
      expect((await change(f, 'suspend')).statusCode).toBe(403);
      expect((await change(f, 'unsuspend')).statusCode).toBe(403);
      expect(await auditActions(f.storeId)).toEqual([]);
    },
  );

  it('blocks text, embedding, audio and image AI for a suspended shop', async () => {
    const f = await fixture('trust_safety');
    expect((await change(f, 'suspend')).statusCode).toBe(201);
    const ai = app.get(AiService);
    expect(
      await ai.run(f.storeId, {
        tier: 'fast',
        purpose: 'ask',
        usageReference: 'test',
        prompt: { version: 'test', instructions: 'Summarize' },
        input: 'Shop',
        output: z.string(),
      }),
    ).toEqual({ kind: 'failure', code: 'AI_PAUSED' });
    await expect(ai.embed(f.storeId, ['Shop'])).rejects.toMatchObject({ code: 'AI_PAUSED' });
    expect(
      await ai.transcribe(f.storeId, {
        audio: { bytes: new Uint8Array(), contentType: 'audio/ogg' },
        hint: '',
        usageReference: 'test',
      }),
    ).toEqual({ kind: 'failure', code: 'AI_PAUSED' });
    expect(await ai.generateImage(f.storeId, { prompt: 'Shop', promptVersion: 'test' })).toEqual({
      kind: 'failure',
      code: 'AI_PAUSED',
    });
  });

  it('leaves the shop active when the staff audit cannot be written', async () => {
    const f = await fixture('trust_safety');
    const audit = vi.spyOn(app.get(StaffAuditService), 'recordForStore');
    audit.mockRejectedValueOnce(new Error('Audit storage unavailable'));
    try {
      expect((await change(f, 'suspend')).statusCode).toBe(500);
      expect(await storeStatus(f.storeId)).toBe('active');
      expect(await auditActions(f.storeId)).toEqual([]);
    } finally {
      audit.mockRestore();
    }
  });

  it('leaves closing stores and their audit history alone', async () => {
    const f = await fixture('super_admin');
    await database.pool.query(
      "update stores set status='closing', delete_after = now() + interval '10 days' where id=$1",
      [f.storeId],
    );
    expect((await change(f, 'suspend')).statusCode).toBe(409);
    expect((await change(f, 'unsuspend')).statusCode).toBe(409);
    expect(await storeStatus(f.storeId)).toBe('closing');
    expect(await auditActions(f.storeId)).toEqual([]);
  });
});
