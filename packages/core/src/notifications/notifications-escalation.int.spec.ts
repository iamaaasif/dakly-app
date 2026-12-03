import 'reflect-metadata';
import { randomInt, randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import type { PushDriver } from '@dakly/providers/push/push-driver';

import { DatabaseModule } from '../platform/database/database.module';
import { SessionsModule } from '../sessions/sessions.module';
import { NotificationsModule } from './notifications.module';
import { NotificationsRepository, type UnopenedCursor } from './notifications.repository';
import { type NotifyInput, NotificationsService } from './notifications.service';
import { PUSH_DRIVER, PushSubscriptionsService } from './push-subscriptions.service';

class TestModule {}
Module({ imports: [DatabaseModule, SessionsModule, NotificationsModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeIds: string[] = [];
const userIds: string[] = [];
let app: NestFastifyApplication;
let notifications: NotificationsService;
let subscriptions: PushSubscriptionsService;
let driver: PushDriver;

const handedOver = (): NotifyInput => ({
  type: 'conversation.handed_over',
  category: 'fix_now',
  dedupeKey: randomUUID(),
  recipientPermission: 'chats.view',
  title: 'A chat needs a person',
  actionUrl: '/chats',
});

// One shop with its owner, who has one registered device.
async function shop(preferences: object = {}) {
  const storeId = randomUUID();
  const userId = randomUUID();
  storeIds.push(storeId);
  userIds.push(userId);
  await admin.pool.query('insert into stores(id,name) values($1,$2)', [storeId, 'রিনার দোকান']);
  await admin.pool.query(
    'insert into users(id,name,phone,phone_verified_at) values($1,$2,$3,now())',
    [userId, 'করিম', `017${randomInt(10000000, 99999999)}`],
  );
  await admin.pool.query(
    "insert into memberships(id,store_id,user_id,built_in_role,status,notification_preferences) values(gen_random_uuid(),$1,$2,'owner','active',$3)",
    [storeId, userId, preferences],
  );
  const endpoint = `https://push.example/${randomUUID()}`;
  const deviceId = await subscriptions.register(userId, {
    endpoint,
    keys: { p256dh: 'k', auth: 'a' },
  });
  return { storeId, userId, deviceId };
}

async function cardAged(storeId: string, minutes: number) {
  await notifications.notify(storeId, handedOver());
  await admin.pool.query(
    'update notifications set created_at = now() - make_interval(mins => $2) where store_id=$1',
    [storeId, minutes],
  );
}

const escalatedAt = async (storeId: string) =>
  (await admin.pool.query('select escalated_at from notifications where store_id=$1', [storeId]))
    .rows[0].escalated_at as Date | null;

describe('unopened Fix now alerts', () => {
  beforeAll(async () => {
    process.env.VAPID_PUBLIC_KEY = 'public';
    process.env.VAPID_PRIVATE_KEY = 'private';
    process.env.VAPID_SUBJECT = 'mailto:ops@dakly.test';
    app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), {
      logger: false,
    });
    await app.init();
    notifications = app.get(NotificationsService);
    subscriptions = app.get(PushSubscriptionsService);
    driver = app.get(PUSH_DRIVER);
  });
  beforeEach(() => vi.restoreAllMocks());
  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      for (const table of ['notifications', 'outbox_events', 'memberships'])
        await admin.pool.query(`delete from ${table} where store_id=any($1::uuid[])`, [storeIds]);
      await admin.pool.query('delete from push_subscriptions where user_id=any($1::uuid[])', [
        userIds,
      ]);
      await admin.pool.query('delete from stores where id=any($1::uuid[])', [storeIds]);
      await admin.pool.query('delete from users where id=any($1::uuid[])', [userIds]);
      await admin.pool.end();
    }
  });

  it('pushes a card once after the member’s wait and never again', async () => {
    const send = vi.spyOn(driver, 'send').mockResolvedValue('sent');
    const a = await shop({ fixNowAlertAfterMinutes: 30 });
    await cardAged(a.storeId, 45);
    await notifications.escalateUnopenedFixNow();
    await notifications.escalateUnopenedFixNow();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![1]).toEqual({
      title: 'A chat needs a person',
      body: null,
      url: '/chats',
    });
    expect(await escalatedAt(a.storeId)).not.toBeNull();
  });

  it('waits the default two hours when the member chose nothing', async () => {
    const send = vi.spyOn(driver, 'send').mockResolvedValue('sent');
    const a = await shop();
    await cardAged(a.storeId, 90);
    await notifications.escalateUnopenedFixNow();
    expect(send).not.toHaveBeenCalled();
    await admin.pool.query(
      "update notifications set created_at = now() - interval '121 minutes' where store_id=$1",
      [a.storeId],
    );
    await notifications.escalateUnopenedFixNow();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends when the owner chooses the full 24-hour wait and the next sweep runs a minute later', async () => {
    const send = vi.spyOn(driver, 'send').mockResolvedValue('sent');
    const a = await shop({ fixNowAlertAfterMinutes: 1440 });
    await cardAged(a.storeId, 1441);
    await notifications.escalateUnopenedFixNow();
    expect(send).toHaveBeenCalledTimes(1);
    expect(await escalatedAt(a.storeId)).not.toBeNull();
  });

  it('sends nothing for a member without the push channel, or for an opened card', async () => {
    const send = vi.spyOn(driver, 'send').mockResolvedValue('sent');
    const smsOnly = await shop({ fixNowAlertAfterMinutes: 15, fixNowAlertChannels: ['sms'] });
    await cardAged(smsOnly.storeId, 60);
    const opened = await shop({ fixNowAlertAfterMinutes: 15 });
    await cardAged(opened.storeId, 60);
    await admin.pool.query("update notifications set status='seen' where store_id=$1", [
      opened.storeId,
    ]);
    await notifications.escalateUnopenedFixNow();
    expect(send).not.toHaveBeenCalled();
    expect(await escalatedAt(smsOnly.storeId)).toBeNull();
  });

  it('removes a device the browser says is gone and keeps the others', async () => {
    const a = await shop({ fixNowAlertAfterMinutes: 15 });
    const kept = await subscriptions.register(a.userId, {
      endpoint: 'https://push.example/kept',
      keys: { p256dh: 'k', auth: 'a' },
    });
    vi.spyOn(driver, 'send').mockImplementation(async (target) =>
      target.endpoint === 'https://push.example/kept' ? 'sent' : 'gone',
    );
    await cardAged(a.storeId, 60);
    await notifications.escalateUnopenedFixNow();
    const left = await admin.pool.query('select id from push_subscriptions where user_id=$1', [
      a.userId,
    ]);
    expect(left.rows.map((row) => row.id)).toEqual([kept]);
  });

  it('keeps team cards in the app when the owner has switched push off', async () => {
    const send = vi.spyOn(driver, 'send').mockResolvedValue('sent');
    const a = await shop({ fixNowAlertAfterMinutes: 15, fixNowAlertChannels: ['sms'] });
    await admin.pool.query(
      `insert into notifications(id,store_id,user_id,category,type,title,status,dedupe_key,created_at)
       select gen_random_uuid(),$1,$2,'fix_now','test','old '||n,'new','old-'||n, now() - interval '5 hours' + make_interval(secs => n)
       from generate_series(1,501) n`,
      [a.storeId, a.userId],
    );
    const other = randomUUID();
    userIds.push(other);
    await admin.pool.query(
      'insert into users(id,name,phone,phone_verified_at) values($1,$2,$3,now())',
      [other, 'রহিম', `018${randomInt(10000000, 99999999)}`],
    );
    await admin.pool.query(
      "insert into memberships(id,store_id,user_id,built_in_role,status,notification_preferences) values(gen_random_uuid(),$1,$2,'support_agent','active','{\"fixNowAlertAfterMinutes\":15}')",
      [a.storeId, other],
    );
    await subscriptions.register(other, {
      endpoint: `https://push.example/${randomUUID()}`,
      keys: { p256dh: 'k', auth: 'a' },
    });
    await admin.pool.query(
      `insert into notifications(id,store_id,user_id,category,type,title,status,dedupe_key,created_at)
       values(gen_random_uuid(),$1,$2,'fix_now','test','newer','new','newer', now() - interval '1 hour')`,
      [a.storeId, other],
    );
    await notifications.escalateUnopenedFixNow();
    expect(send).not.toHaveBeenCalled();
  });

  it('pages owner cards without skipping any that share a microsecond timestamp', async () => {
    const a = await shop({ fixNowAlertAfterMinutes: 15 });
    // One statement, so every row gets the same now() with its microseconds.
    await admin.pool.query(
      `insert into notifications(id,store_id,user_id,category,type,title,status,dedupe_key,created_at)
       select gen_random_uuid(),$1,$2,'fix_now','test','same '||n,'new','same-'||n, now() - interval '3 hours' - interval '123 microseconds'
       from generate_series(1,1001) n`,
      [a.storeId, a.userId],
    );
    const repository = app.get(NotificationsRepository);
    const to = new Date();
    const from = new Date(to.getTime() - 24 * 60 * 60 * 1000);
    let after: UnopenedCursor | undefined;
    const ids: string[] = [];
    for (const size of [500, 500, 1]) {
      const page = await repository.unopenedFixNow(a.storeId, {
        userId: a.userId,
        from,
        to,
        after,
      });
      expect(page).toHaveLength(size);
      ids.push(...page.map(({ id }) => id));
      const last = page.at(-1)!;
      after = { id: last.id, time: last.cursorTime };
    }
    expect(new Set(ids).size).toBe(1001);
    expect(
      await repository.unopenedFixNow(a.storeId, { userId: a.userId, from, to, after }),
    ).toEqual([]);
  });
});
