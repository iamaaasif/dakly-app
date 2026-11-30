import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { afterAll, beforeAll, expect, it } from 'vitest';

import type { StoreAccess } from '@dakly/contracts/team';
import { createDatabase } from '@dakly/db/client';

import { WebsiteVisitorMessagingService } from '../messaging/website-visitor-messaging.service';
import { DatabaseModule } from '../platform/database/database.module';
import { newId } from '../platform/database/new-id';
import { AppError } from '../platform/errors/app-error';
import { WebsiteChannelModule } from '../website-channel/website-channel.module';
import { WebsiteChannelService } from '../website-channel/website-channel.service';
import { WebsiteChatModule } from './website-chat.module';
import { WebsiteChatService } from './website-chat.service';

class TestModule {}
Module({ imports: [DatabaseModule, WebsiteChannelModule, WebsiteChatModule] })(TestModule);

const admin = createDatabase(process.env.DATABASE_ADMIN_URL!);
const fixtures: string[] = [];
const owner = { role: 'owner' } as StoreAccess;
const settings = {
  allowedDomains: ['shop.com'],
  widget: { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' as const },
};
let app: INestApplicationContext;

beforeAll(async () => {
  app = await NestFactory.createApplicationContext(TestModule, { logger: false });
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
      await admin.pool.query(`delete from ${table} where store_id = any($1::uuid[])`, [fixtures]);
    await admin.pool.query('delete from stores where id = any($1::uuid[])', [fixtures]);
  } finally {
    await admin.pool.end();
  }
});

async function shop() {
  const storeId = randomUUID();
  await admin.pool.query('insert into stores (id, name, extensions) values ($1, $2, $3)', [
    storeId,
    'Website chat test',
    [],
  ]);
  fixtures.push(storeId);
  const { siteKey } = await app.get(WebsiteChannelService).enable(storeId, owner, null, settings);
  const chat = app.get(WebsiteChatService);
  const session = await chat.startSession({ siteKey }, 'https://shop.com', randomUUID());
  return { storeId, siteKey, chat, token: session.visitorToken };
}

const send = (
  chat: WebsiteChatService,
  token: string,
  text: string,
  clientMessageId: string = randomUUID(),
) =>
  chat.sendMessage(
    token,
    'https://shop.com',
    { clientMessageId, text, uploadIds: [], botCheckToken: 'fake-bot-check-pass' },
    'ip',
  );

it('stores a visitor message once, in the right shop, and returns it as history', async () => {
  const a = await shop();
  const b = await shop();
  const id = randomUUID();
  expect(await send(a.chat, a.token, 'দাম কত?', id)).toEqual({ stored: true });
  expect(await send(a.chat, a.token, 'দাম কত?', id)).toEqual({ stored: false });

  const rows = await admin.pool.query(
    `select m.store_id, m.body, c.channel from messages m join conversations c on c.id = m.conversation_id`,
    [],
  );
  const mine = rows.rows.filter(({ store_id }) => store_id === a.storeId);
  expect(mine).toEqual([{ store_id: a.storeId, body: 'দাম কত?', channel: 'website' }]);
  expect(rows.rows.some(({ store_id }) => store_id === b.storeId)).toBe(false);

  const history = await a.chat.messages(a.token, 'https://shop.com', { limit: 50 }, 'ip');
  expect(history.messages).toMatchObject([{ from: 'visitor', text: 'দাম কত?' }]);
  expect(
    (await b.chat.messages(b.token, 'https://shop.com', { limit: 50 }, 'ip')).messages,
  ).toEqual([]);
});

it('shows the shop reply and leaves out internal notes, and pages with after', async () => {
  const a = await shop();
  await send(a.chat, a.token, 'one');
  await send(a.chat, a.token, 'two');
  const {
    rows: [conversation],
  } = await admin.pool.query<{ id: string }>('select id from conversations where store_id = $1', [
    a.storeId,
  ]);
  const insert = (kind: string, authorType: string, body: string) =>
    admin.pool.query(
      `insert into messages (id, store_id, conversation_id, direction, author_type, kind, body, status)
       values ($6, $1, $2, 'out', $3, $4, $5, 'sent')`,
      [a.storeId, conversation!.id, authorType, kind, body, newId()],
    );
  await insert('note', 'system', 'internal note');
  await insert('text', 'ai', 'Price is 500');
  const all = (await a.chat.messages(a.token, 'https://shop.com', { limit: 50 }, 'ip')).messages;
  expect(all.map(({ text }) => text)).toEqual(['one', 'two', 'Price is 500']);
  expect(all.at(-1)?.from).toBe('shop');
  const rest = await a.chat.messages(
    a.token,
    'https://shop.com',
    { after: all[0]!.id, limit: 50 },
    'ip',
  );
  expect(rest.messages.map(({ text }) => text)).toEqual(['two', 'Price is 500']);
});

it('keeps one visitor from reading another visitor in the same shop or in another shop', async () => {
  const a = await shop();
  const other = await a.chat.startSession({ siteKey: a.siteKey }, 'https://shop.com', randomUUID());
  const b = await shop();
  await send(a.chat, a.token, 'first visitor secret');
  await send(a.chat, other.visitorToken, 'second visitor text');
  await send(b.chat, b.token, 'other shop text');

  const read = async (chat: WebsiteChatService, token: string, after?: string) =>
    (await chat.messages(token, 'https://shop.com', { after, limit: 50 }, 'ip')).messages;
  const first = await read(a.chat, a.token);
  const second = await read(a.chat, other.visitorToken);
  expect(first.map(({ text }) => text)).toEqual(['first visitor secret']);
  expect(second.map(({ text }) => text)).toEqual(['second visitor text']);
  expect((await read(b.chat, b.token)).map(({ text }) => text)).toEqual(['other shop text']);

  // A cursor taken from someone else's message must not reveal their later messages.
  expect(await read(a.chat, other.visitorToken, first[0]!.id)).toEqual(
    second.filter(({ id }) => id > first[0]!.id),
  );
});

it('refuses a missing token and a disallowed site, challenges a burst, and lets a calm chat through', async () => {
  const a = await shop();
  const code = (work: Promise<unknown>) =>
    work.then(
      () => 'ok',
      (error: unknown) => (error instanceof AppError ? error.code : 'other'),
    );
  const body = {
    clientMessageId: randomUUID(),
    text: 'hi',
    uploadIds: [],
    botCheckToken: 'fake-bot-check-pass',
  };
  expect(await code(a.chat.sendMessage(undefined, 'https://shop.com', body, 'ip'))).toBe(
    'WEBSITE_CHAT_TOKEN_INVALID',
  );
  expect(await code(a.chat.sendMessage(a.token, 'https://evil.com', body, 'ip'))).toBe(
    'WEBSITE_CHAT_ORIGIN_NOT_ALLOWED',
  );
  const fresh = await a.chat.startSession({ siteKey: a.siteKey }, 'https://shop.com', 'ip');
  const calm = { clientMessageId: randomUUID(), text: 'hi', uploadIds: [] };
  expect(
    await code(a.chat.sendMessage(fresh.visitorToken, 'https://shop.com', calm, 'calm-ip')),
  ).toBe('ok');
  // The sixth message inside ten seconds is a burst: no token is refused, a good token is let in.
  const sendBurst = (token?: string) =>
    code(
      a.chat.sendMessage(
        fresh.visitorToken,
        'https://shop.com',
        { clientMessageId: randomUUID(), text: 'x', uploadIds: [], botCheckToken: token },
        'burst-ip',
      ),
    );
  for (let count = 0; count < 4; count += 1) await sendBurst();
  expect(await sendBurst()).toBe('WEBSITE_CHAT_BOT_CHECK_FAILED');
  expect(await sendBurst('bad')).toBe('WEBSITE_CHAT_BOT_CHECK_FAILED');
  expect(await sendBurst('fake-bot-check-pass')).toBe('ok');
  expect(await sendBurst()).toBe('ok');
});

it('stops a visitor token when the channel is disconnected', async () => {
  const a = await shop();
  await admin.pool.query(
    `update channel_connections set status = 'disconnected' where store_id = $1`,
    [a.storeId],
  );
  await expect(send(a.chat, a.token, 'hello')).rejects.toMatchObject({
    code: 'WEBSITE_CHAT_NOT_FOUND',
  });
});

it('stores a visitor photo as an already stored attachment and asks for it to be read', async () => {
  const a = await shop();
  const identity = await a.chat.saveVisitorDetails(a.token, 'https://shop.com');
  const photo = {
    objectKey: `stores/${a.storeId}/website-chat/x/y`,
    contentType: 'image/png',
    sizeBytes: 10,
  };
  const outcome = await app.get(WebsiteVisitorMessagingService).receive(
    a.storeId,
    {
      channelConnectionId: identity.channelConnectionId,
      visitorId: identity.visitorId,
      clientMessageId: randomUUID(),
      text: '',
      photos: [photo],
    },
    new Date(),
  );
  expect(outcome).toBe('stored');
  const { rows } = await admin.pool.query(
    `select m.kind, m.body, m.attachments, c.last_message_preview,
            (select count(*)::int from outbox_events o
              where o.store_id = m.store_id and o.type = 'message.attachments_requested') as requested
       from messages m join conversations c on c.id = m.conversation_id where m.store_id = $1`,
    [a.storeId],
  );
  expect(rows).toEqual([
    {
      kind: 'image',
      body: null,
      attachments: [{ kind: 'image', status: 'stored', ...photo }],
      last_message_preview: 'Photo',
      requested: 1,
    },
  ]);
});

it('keeps the page of the visitor latest message on their contact identity', async () => {
  const a = await shop();
  const identity = await a.chat.saveVisitorDetails(a.token, 'https://shop.com');
  const write = (pageUrl: string) =>
    app.get(WebsiteVisitorMessagingService).receive(
      a.storeId,
      {
        channelConnectionId: identity.channelConnectionId,
        visitorId: identity.visitorId,
        clientMessageId: randomUUID(),
        text: 'hi',
        photos: [],
        pageUrl,
      },
      new Date(),
    );
  await write('https://shop.com/shoes');
  await write('https://shop.com/bags');
  const { rows } = await admin.pool.query(
    'select last_page_url from contact_identities where store_id = $1',
    [a.storeId],
  );
  expect(rows).toEqual([{ last_page_url: 'https://shop.com/bags' }]);
});

it('saves the number a visitor gives on their own profile', async () => {
  const a = await shop();
  await send(a.chat, a.token, 'hello');
  await a.chat.savePhone(a.token, 'https://shop.com', { phone: '01712345678' }, 'ip');
  const { rows } = await admin.pool.query(
    'select phone from contacts where store_id = $1 and phone is not null',
    [a.storeId],
  );
  expect(rows).toEqual([{ phone: '01712345678' }]);
});

it('stores a call-back request as a message in the visitor language and saves the number', async () => {
  const a = await shop();
  const input = {
    clientMessageId: randomUUID(),
    phone: '01712345678',
    note: 'After 5 pm',
    language: 'en' as const,
    botCheckToken: 'fake-bot-check-pass',
  };
  expect(await a.chat.requestCallback(a.token, 'https://shop.com', input, 'ip')).toEqual({
    stored: true,
  });
  // The same request sent again by a retry is stored once.
  expect(await a.chat.requestCallback(a.token, 'https://shop.com', input, 'ip')).toEqual({
    stored: false,
  });
  const messages = await admin.pool.query(
    `select body from messages where store_id = $1 and direction = 'in'`,
    [a.storeId],
  );
  expect(messages.rows).toEqual([{ body: 'Call-back request: 01712345678\nAfter 5 pm' }]);
  const contacts = await admin.pool.query(
    'select phone from contacts where store_id = $1 and phone is not null',
    [a.storeId],
  );
  expect(contacts.rows).toEqual([{ phone: '01712345678' }]);
});

it('fills an empty profile from the details of the shop page and never replaces what is there', async () => {
  const a = await shop();
  const details = { name: 'Rahim Uddin', email: 'Rahim@Example.com', phone: '01712345678' };
  // No message yet means no profile, so nothing is saved and nothing fails.
  await a.chat.saveVisitorDetails(a.token, 'https://shop.com', details, 'ip');
  expect(
    (await admin.pool.query('select 1 from contacts where store_id = $1', [a.storeId])).rows,
  ).toEqual([]);

  await send(a.chat, a.token, 'hello');
  await a.chat.saveVisitorDetails(a.token, 'https://shop.com', details, 'ip');
  const profile = () =>
    admin.pool
      .query('select name, email, phone from contacts where store_id = $1', [a.storeId])
      .then(({ rows }) => rows);
  expect(await profile()).toEqual([
    { name: 'Rahim Uddin', email: 'rahim@example.com', phone: '01712345678' },
  ]);

  await a.chat.saveVisitorDetails(
    a.token,
    'https://shop.com',
    { name: 'Someone Else', email: 'other@example.com', phone: '01898765432' },
    'ip',
  );
  expect(await profile()).toEqual([
    { name: 'Rahim Uddin', email: 'rahim@example.com', phone: '01712345678' },
  ]);
});

it('does not take details from a page that is not an allowed domain', async () => {
  const a = await shop();
  await send(a.chat, a.token, 'hello');
  await expect(
    a.chat.saveVisitorDetails(a.token, 'https://evil.com', { name: 'Rahim Uddin' }, 'ip'),
  ).rejects.toMatchObject({ code: 'WEBSITE_CHAT_ORIGIN_NOT_ALLOWED' });
});
