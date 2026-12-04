import 'reflect-metadata';
import { randomInt, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { resetEnvForTests } from '../platform/config/env';
import { DatabaseModule } from '../platform/database/database.module';
import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { registerSessionCookies } from '../platform/http/session-cookie';
import { SessionsModule } from '../sessions/sessions.module';
import { SessionsService } from '../sessions/sessions.service';
import { NotificationsModule } from './notifications.module';

class TestModule {}
Module({ imports: [DatabaseModule, SessionsModule, NotificationsModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [];
const userIds: string[] = [];
let app: NestFastifyApplication;

async function signedInMember(storeId: string, role: 'owner' | 'support_agent') {
  const userId = randomUUID();
  const phone = `017${randomInt(10000000, 99999999)}`;
  userIds.push(userId);
  await admin.pool.query(
    'insert into users(id,name,phone,phone_verified_at) values($1,$2,$3,now())',
    [userId, 'করিম', phone],
  );
  await admin.pool.query(
    "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,$3,'active')",
    [storeId, userId, role],
  );
  const sessions = app.get(SessionsService);
  const { token, session } = await sessions.create(userId, { isRemembered: false });
  await sessions.setActiveStore(userId, session.id, storeId);
  return {
    userId,
    storeId,
    phone,
    headers: { cookie: `dakly_session=${token}`, origin: 'http://localhost:3000' },
  };
}

const subscription = (endpoint = `https://push.example/${randomUUID()}`) => ({
  endpoint,
  keys: { p256dh: 'BKey', auth: 'authKey' },
});

describe('notification preferences and push subscriptions', () => {
  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), {
      logger: false,
    });
    await registerSessionCookies(app);
    app.useGlobalFilters(new AppErrorFilter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
  });
  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await admin.pool.query('delete from push_subscriptions where user_id=any($1::uuid[])', [
        userIds,
      ]);
      await admin.pool.query('delete from memberships where store_id=any($1::uuid[])', [storeIds]);
      await admin.pool.query('delete from sessions where user_id=any($1::uuid[])', [userIds]);
      await admin.pool.query('delete from stores where id=any($1::uuid[])', [storeIds]);
      await admin.pool.query('delete from users where id=any($1::uuid[])', [userIds]);
      await admin.pool.end();
    }
  });

  async function shopWithTwoMembers() {
    const id = randomUUID();
    storeIds.push(id);
    await admin.pool.query('insert into stores(id,name) values($1,$2)', [id, 'রিনার দোকান']);
    return [await signedInMember(id, 'owner'), await signedInMember(id, 'support_agent')] as const;
  }

  it('reads defaults, saves one member’s choice and leaves the other member’s alone', async () => {
    const [owner, agent] = await shopWithTwoMembers();
    const read = (viewer: typeof owner) =>
      app.inject({ method: 'GET', url: '/notifications/preferences', headers: viewer.headers });

    expect((await read(owner)).json()).toEqual({
      fixNowAlertAfterMinutes: 120,
      fixNowAlertChannels: ['push', 'sms'],
      digest: 'daily',
    });
    const chosen = { fixNowAlertAfterMinutes: 30, fixNowAlertChannels: ['push'], digest: 'weekly' };
    const saved = await app.inject({
      method: 'PUT',
      url: '/notifications/preferences',
      headers: owner.headers,
      payload: chosen,
    });
    expect(saved.statusCode).toBe(200);
    expect((await read(owner)).json()).toEqual(chosen);
    expect((await read(agent)).json().digest).toBe('daily');
  });

  it('persists exact verified-phone consent separately from preferences and restricts it to the owner', async () => {
    const [owner, agent] = await shopWithTwoMembers();
    const url = '/notifications/whatsapp-digest';
    vi.stubEnv('META_CHANNEL_DRIVER', 'fake');
    vi.stubEnv('META_OAUTH_REDIRECT_URI', 'http://localhost:3000/integrations/meta');
    vi.stubEnv('CODE_HASH_KEY', Buffer.alloc(32, 5).toString('base64'));
    vi.stubEnv('WHATSAPP_DIGEST_STORE_ID', owner.storeId);
    vi.stubEnv('WHATSAPP_DIGEST_CONNECTION_ID', randomUUID());
    vi.stubEnv('WHATSAPP_DIGEST_TEMPLATE_ID', randomUUID());
    resetEnvForTests();
    try {
      const optIn = await app.inject({
        method: 'PUT',
        url,
        headers: owner.headers,
        payload: { enabled: true, phone: owner.phone },
      });
      expect(optIn.statusCode).toBe(200);
      expect(optIn.json()).toEqual({
        enabled: true,
        maskedPhone: expect.stringContaining('XXX'),
        availability: 'available',
      });
      expect(optIn.body).not.toContain(owner.phone);
      expect((await app.inject({ method: 'GET', url, headers: agent.headers })).statusCode).toBe(
        403,
      );

      const preferences = {
        fixNowAlertAfterMinutes: 30,
        fixNowAlertChannels: ['push'],
        digest: 'weekly',
      };
      const save = await app.inject({
        method: 'PUT',
        url: '/notifications/preferences',
        headers: owner.headers,
        payload: preferences,
      });
      expect(save.json()).toEqual(preferences);
      expect(
        (await app.inject({ method: 'GET', url, headers: owner.headers })).json(),
      ).toMatchObject({ enabled: true });

      const optOut = await app.inject({
        method: 'PUT',
        url,
        headers: owner.headers,
        payload: { enabled: false },
      });
      expect(optOut.json()).toMatchObject({ enabled: false });
      expect(
        (
          await app.inject({
            method: 'GET',
            url: '/notifications/preferences',
            headers: owner.headers,
          })
        ).json(),
      ).toEqual(preferences);
    } finally {
      vi.unstubAllEnvs();
      resetEnvForTests();
    }
  });

  it('refuses an alert time under 15 minutes', async () => {
    const [owner] = await shopWithTwoMembers();
    const response = await app.inject({
      method: 'PUT',
      url: '/notifications/preferences',
      headers: owner.headers,
      payload: { fixNowAlertAfterMinutes: 5, fixNowAlertChannels: [], digest: 'off' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('registers a device once per endpoint and lets only its owner remove it', async () => {
    const [owner, agent] = await shopWithTwoMembers();
    const body = subscription();
    const post = (viewer: typeof owner) =>
      app.inject({
        method: 'POST',
        url: '/push-subscriptions',
        headers: viewer.headers,
        payload: body,
      });

    const first = (await post(owner)).json<{ id: string }>();
    expect((await post(owner)).json<{ id: string }>().id).toBe(first.id);

    const otherRemove = await app.inject({
      method: 'DELETE',
      url: `/push-subscriptions/${first.id}`,
      headers: agent.headers,
    });
    expect(otherRemove.statusCode).toBe(404);

    // The same browser signed in as another member moves to that member.
    const moved = (await post(agent)).json<{ id: string }>();
    expect(moved.id).toBe(first.id);
    const ownerRemove = await app.inject({
      method: 'DELETE',
      url: `/push-subscriptions/${first.id}`,
      headers: owner.headers,
    });
    expect(ownerRemove.statusCode).toBe(404);
    const agentRemove = await app.inject({
      method: 'DELETE',
      url: `/push-subscriptions/${first.id}`,
      headers: agent.headers,
    });
    expect(agentRemove.statusCode).toBe(204);
  });
});
