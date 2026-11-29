import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import type { RealtimeServerFrame } from '@dakly/contracts/realtime';
import { createDatabase } from '@dakly/db/client';

import { loadEnv } from '../platform/config/env';
import { DatabaseModule } from '../platform/database/database.module';
import { registerSessionCookies } from '../platform/http/session-cookie';
import { SessionsModule } from '../sessions/sessions.module';
import { SessionsService } from '../sessions/sessions.service';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeModule } from './realtime.module';

class TestModule {}
Module({ imports: [DatabaseModule, SessionsModule, RealtimeModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const storeId = randomUUID();
const userIds: string[] = [];
let app: NestFastifyApplication;
let baseUrl: string;

async function member() {
  const userId = randomUUID();
  userIds.push(userId);
  await admin.pool.query('insert into users(id,name,email) values($1::uuid,$2,$1::text || $3)', [
    userId,
    'করিম',
    '@example.test',
  ]);
  await admin.pool.query(
    "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,'support_agent','active')",
    [storeId, userId],
  );
  const sessions = app.get(SessionsService);
  const { token, session } = await sessions.create(userId, { isRemembered: false });
  await sessions.setActiveStore(userId, session.id, storeId);
  return { userId, sessionId: session.id, cookie: `dakly_session=${token}` };
}

async function openSocket(cookie: string) {
  const ws = new WebSocket(`${baseUrl.replace('http', 'ws')}/realtime`, {
    headers: { cookie, origin: loadEnv().WEB_ORIGINS[0]! },
  });
  const frames: RealtimeServerFrame[] = [];
  let closeCode: number | undefined;
  ws.on('message', (data) => frames.push(JSON.parse(data.toString()) as RealtimeServerFrame));
  ws.on('close', (code) => (closeCode = code));
  await new Promise<void>((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  ws.send(JSON.stringify({ type: 'resume' }));
  return { ws, frames, closeCode: () => closeCode };
}

async function until(condition: () => boolean) {
  for (let attempt = 0; attempt < 200 && !condition(); attempt += 1) await setTimeout(25);
  expect(condition()).toBe(true);
}

describe('RealtimeGateway with a real session and membership', () => {
  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), {
      logger: false,
    });
    await registerSessionCookies(app);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
    await admin.pool.query('insert into stores(id,name) values($1,$2)', [storeId, 'রিনার দোকান']);
  });
  afterAll(async () => {
    try {
      await app?.close();
    } finally {
      await admin.pool.query('delete from memberships where store_id=$1', [storeId]);
      await admin.pool.query('delete from account_security_events where user_id=any($1::uuid[])', [
        userIds,
      ]);
      await admin.pool.query('delete from sessions where user_id=any($1::uuid[])', [userIds]);
      await admin.pool.query('delete from stores where id=$1', [storeId]);
      await admin.pool.query('delete from users where id=any($1::uuid[])', [userIds]);
      await admin.pool.end();
    }
  });

  it('closes a socket with 4401 at the next sweep once its session is revoked or its membership ends', async () => {
    const [revoked, removed, active] = [await member(), await member(), await member()];
    const sockets = await Promise.all(
      [revoked, removed, active].map((viewer) => openSocket(viewer.cookie)),
    );
    await until(() => sockets.every((socket) => socket.frames.length === 1));
    await app.get(SessionsService).revoke(revoked.userId, revoked.sessionId);
    await admin.pool.query(
      "update memberships set status='removed' where store_id=$1 and user_id=$2",
      [storeId, removed.userId],
    );
    await app.get(RealtimeGateway).sweep();
    await until(() => sockets[0]!.closeCode() === 4401 && sockets[1]!.closeCode() === 4401);
    await until(() => sockets[2]!.frames.some((frame) => frame.type === 'heartbeat'));
    expect(sockets[2]!.closeCode()).toBeUndefined();
    sockets[2]!.ws.close();
  });

  it('refuses an upgrade for a session whose membership has ended', async () => {
    const viewer = await member();
    await admin.pool.query(
      "update memberships set status='removed' where store_id=$1 and user_id=$2",
      [storeId, viewer.userId],
    );
    await expect(openSocket(viewer.cookie)).rejects.toThrow('401');
  });
});
