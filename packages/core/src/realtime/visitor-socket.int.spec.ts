import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';

import type { StoreAccess } from '@dakly/contracts/team';
import {
  VISITOR_REALTIME_PATH,
  VISITOR_REALTIME_PROTOCOL,
  type VisitorServerFrame,
} from '@dakly/contracts/website-chat';
import { createDatabase } from '@dakly/db/client';

import { ChannelDispatchService } from '../messaging/channel-dispatch.service';
import { MessagingModule } from '../messaging/messaging.module';
import { MessagingService } from '../messaging/messaging.service';
import { WebsiteVisitorSignalsService } from '../messaging/website-visitor-signals.service';
import { DatabaseModule } from '../platform/database/database.module';
import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { SessionsModule } from '../sessions/sessions.module';
import { WebsiteChannelModule } from '../website-channel/website-channel.module';
import { WebsiteChannelService } from '../website-channel/website-channel.service';
import { WebsiteChatModule } from '../website-chat/website-chat.module';
import { WebsiteChatService } from '../website-chat/website-chat.service';
import { RealtimeModule } from './realtime.module';
import { VisitorSocketService } from './visitor-socket.service';

class TestModule {}
Module({
  imports: [
    DatabaseModule,
    MessagingModule,
    SessionsModule,
    WebsiteChannelModule,
    WebsiteChatModule,
    RealtimeModule,
  ],
})(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const owner = { role: 'owner' } as StoreAccess;
const ORIGIN = 'https://shop.com';
const storeIds: string[] = [];
const staffId = randomUUID();
let app: NestFastifyApplication;
let baseUrl: string;

type Visitor = Awaited<ReturnType<typeof visitor>>;

async function visitor() {
  const storeId = randomUUID();
  await admin.pool.query('insert into stores (id, name, extensions) values ($1, $2, $3)', [
    storeId,
    'Visitor socket test',
    ['chats'],
  ]);
  storeIds.push(storeId);
  const { siteKey } = await app.get(WebsiteChannelService).enable(storeId, owner, null, {
    allowedDomains: ['shop.com'],
    widget: { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' },
  });
  const chat = app.get(WebsiteChatService);
  const { visitorToken: token } = await chat.startSession({ siteKey }, ORIGIN, randomUUID());
  const say = (text: string) =>
    chat.sendMessage(
      token,
      ORIGIN,
      { clientMessageId: randomUUID(), text, uploadIds: [], botCheckToken: 'fake-bot-check-pass' },
      'ip',
    );
  await say('দাম কত?');
  const {
    rows: [chatRow],
  } = await admin.pool.query<{
    conversationId: string;
    contactId: string;
    connectionId: string;
    identityId: string;
  }>(
    `select c.id as "conversationId", c.contact_id as "contactId",
            c.channel_connection_id as "connectionId", i.id as "identityId"
       from conversations c join contact_identities i
         on i.store_id = c.store_id and i.contact_id = c.contact_id
      where c.store_id = $1`,
    [storeId],
  );
  return { storeId, token, chat, say, ...chatRow! };
}

// What a shop reply goes through: saved as a queued message, then sent by the send job.
async function reply(shop: Visitor, content: string) {
  const { messageId } = await app.get(MessagingService).queueChannelMessage(shop.storeId, {
    channel: 'website',
    contactId: shop.contactId,
    connectionId: shop.connectionId,
    identityId: shop.identityId,
    category: 'staff_reply',
    content,
    operationKey: randomUUID(),
    actor: { kind: 'user', userId: staffId },
  });
  return messageId;
}

async function send(messageId: string, shop: Visitor) {
  await app.get(ChannelDispatchService).sendQueuedMessage(shop.storeId, messageId);
  const { rows } = await admin.pool.query('select status, error_code from messages where id = $1', [
    messageId,
  ]);
  expect(rows[0]).toMatchObject({ status: 'sent' });
}

async function openSocket(token: string, origin = ORIGIN) {
  const ws = new WebSocket(
    `${baseUrl.replace('http', 'ws')}${VISITOR_REALTIME_PATH}`,
    [VISITOR_REALTIME_PROTOCOL, token],
    { headers: { origin } },
  );
  const frames: VisitorServerFrame[] = [];
  let closeCode: number | undefined;
  ws.on('message', (data) => frames.push(JSON.parse(data.toString()) as VisitorServerFrame));
  ws.on('close', (code) => (closeCode = code));
  await new Promise<void>((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('error', reject);
  });
  return { ws, frames, closeCode: () => closeCode };
}

async function resumed(token: string, lastId?: string) {
  const socket = await openSocket(token);
  socket.ws.send(JSON.stringify({ type: 'resume', lastId }));
  await until(() => socket.frames.some((frame) => frame.type === 'ready'));
  return socket;
}

async function until(condition: () => boolean) {
  for (let attempt = 0; attempt < 200 && !condition(); attempt += 1) await setTimeout(25);
  expect(condition()).toBe(true);
}

const texts = (frames: VisitorServerFrame[]) =>
  frames.flatMap((frame) => (frame.type === 'message' ? [frame.data.text] : []));

describe('a website visitor on the realtime gateway', () => {
  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), {
      logger: false,
    });
    app.useGlobalFilters(new AppErrorFilter());
    await admin.pool.query('insert into users (id, name, email) values ($1, $2, $3)', [
      staffId,
      'Staff',
      `${staffId}@example.test`,
    ]);
    await app.listen(0, '127.0.0.1');
    baseUrl = await app.getUrl();
  });

  afterAll(async () => {
    try {
      await app?.close();
      for (const table of [
        'outbox_events',
        'consents',
        'messages',
        'conversations',
        'contact_identities',
        'contacts',
        'channel_connections',
      ])
        await admin.pool.query(`delete from ${table} where store_id = any($1::uuid[])`, [storeIds]);
      await admin.pool.query('delete from stores where id = any($1::uuid[])', [storeIds]);
      await admin.pool.query('delete from users where id = $1', [staffId]);
    } finally {
      await admin.pool.end();
    }
  });

  it('replays what the visitor already has, then pushes a shop reply as it is sent', async () => {
    const shop = await visitor();
    const socket = await resumed(shop.token);
    // The visitor's own first message comes back too, so a second tab shows it.
    expect(texts(socket.frames)).toEqual(['দাম কত?']);

    const messageId = await reply(shop, 'জি, ৫০০ টাকা');
    // Saved but not sent: nothing reaches the visitor yet.
    await setTimeout(100);
    expect(texts(socket.frames)).toEqual(['দাম কত?']);
    await send(messageId, shop);
    await until(() => texts(socket.frames).length === 2);
    expect(socket.frames.at(-1)).toMatchObject({
      type: 'message',
      id: messageId,
      data: { from: 'shop', text: 'জি, ৫০০ টাকা' },
    });
    socket.ws.close();
  });

  it('replays only what came after the last id, after a reconnect', async () => {
    const shop = await visitor();
    const first = await reply(shop, 'one');
    await send(first, shop);
    const socket = await resumed(shop.token);
    expect(texts(socket.frames)).toEqual(['দাম কত?', 'one']);
    socket.ws.close();
    await until(() => socket.closeCode() !== undefined);

    const second = await reply(shop, 'two');
    await send(second, shop);
    const again = await resumed(shop.token, first);
    expect(texts(again.frames)).toEqual(['two']);
    again.ws.close();
  });

  it('holds back replies, typing and read signals from a suspended shop', async () => {
    const shop = await visitor();
    const messageId = await reply(shop, 'This should stay private');
    await admin.pool.query("update stores set status='suspended' where id=$1", [shop.storeId]);
    const socket = await resumed(shop.token);
    try {
      await app.get(ChannelDispatchService).sendQueuedMessage(shop.storeId, messageId);
      const { rows } = await admin.pool.query(
        'select status, error_code from messages where id = $1',
        [messageId],
      );
      expect(rows[0]).toMatchObject({ status: 'failed', error_code: 'store_inactive' });
      const signals = app.get(WebsiteVisitorSignalsService);
      await signals.agentTyping(shop.storeId, shop.conversationId, true);
      await signals.chatSeen(shop.storeId, shop.conversationId);
      expect(socket.frames.map((frame) => frame.type)).toEqual(['message', 'ready']);
      expect(texts(socket.frames)).toEqual(['দাম কত?']);
    } finally {
      socket.ws.close();
    }
  });

  it('shows the shop typing and seeing the chat, to the visitor only', async () => {
    const shop = await visitor();
    const other = await visitor();
    const socket = await resumed(shop.token);
    const otherSocket = await resumed(other.token);
    const signals = app.get(WebsiteVisitorSignalsService);
    await signals.agentTyping(shop.storeId, shop.conversationId, true);
    await signals.chatSeen(shop.storeId, shop.conversationId);
    await until(() => socket.frames.some((frame) => frame.type === 'seen'));
    expect(socket.frames.filter((frame) => frame.type === 'typing')).toEqual([
      { type: 'typing', data: { isTyping: true } },
    ]);
    expect(otherSocket.frames.map((frame) => frame.type)).toEqual(['message', 'ready']);
    socket.ws.close();
    otherSocket.ws.close();
  });

  it('refuses a bad token and a site that is not allowed, and ends the socket when the site is removed', async () => {
    const shop = await visitor();
    await expect(openSocket('not-a-token')).rejects.toThrow('401');
    await expect(openSocket(shop.token, 'https://evil.example')).rejects.toThrow('401');
    const socket = await resumed(shop.token);
    await app.get(WebsiteChannelService).updateSettings(shop.storeId, owner, {
      allowedDomains: ['other.com'],
      widget: { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' },
    });
    await app.get(VisitorSocketService).sweep();
    await until(() => socket.closeCode() === 4401);
  });

  it('closes a socket that sends anything but one resume frame', async () => {
    const shop = await visitor();
    const socket = await resumed(shop.token);
    socket.ws.send(JSON.stringify({ type: 'resume' }));
    await until(() => socket.closeCode() === 1008);
  });

  it('answers at once with what is new, and holds the request until a reply is sent', async () => {
    const shop = await visitor();
    const { chat, token } = shop;
    const first = await chat.poll(token, ORIGIN, {}, 'ip');
    expect(first.frames.map((frame) => frame.type)).toEqual(['message']);

    const lastId = first.frames[0]!.type === 'message' ? first.frames[0].id : undefined;
    const waiting = chat.poll(token, ORIGIN, { lastId }, 'ip');
    const messageId = await reply(shop, 'পরে জানাচ্ছি');
    await send(messageId, shop);
    const answer = await waiting;
    expect(texts(answer.frames)).toEqual(['পরে জানাচ্ছি']);
  });

  it('passes on typing while it waits', async () => {
    const shop = await visitor();
    const { chat, token } = shop;
    const lastId = (await chat.poll(token, ORIGIN, {}, 'ip')).frames.flatMap((f) =>
      f.type === 'message' ? [f.id] : [],
    )[0];
    const waiting = chat.poll(token, ORIGIN, { lastId }, 'ip');
    await setTimeout(50);
    await app
      .get(WebsiteVisitorSignalsService)
      .agentTyping(shop.storeId, shop.conversationId, true);
    expect((await waiting).frames).toEqual([{ type: 'typing', data: { isTyping: true } }]);
  });
});
