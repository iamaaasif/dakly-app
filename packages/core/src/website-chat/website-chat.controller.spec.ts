import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { VisitorTokens } from './visitor-tokens';
import { WebsiteChatController } from './website-chat.controller';
import { chatError } from './website-chat.errors';
import { WebsiteChatService } from './website-chat.service';

const now = new Date('2026-11-29T06:00:00Z');
const widget = { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' } as const;
const tokens = new VisitorTokens(Buffer.alloc(32, 'test-key'));
const stored = new Set<string>();
const verified = new Set<string>();
// When true, the soft limits are over, as for a visitor who sends in a burst.
let isBursting = false;

function site(allowedDomains: string[]) {
  return {
    storeId: 'store-1',
    channelConnectionId: 'conn-1',
    isAiLive: false,
    allowedDomains,
    widget,
    siteKeyHint: 'aaaa',
    widgetSeenAt: null,
    createdAt: now.toISOString(),
  };
}

const service = new WebsiteChatService(
  {
    resolveConnection: async (_store: string, connection: string) =>
      connection === 'conn-1' ? site(['shop.com']) : null,
  } as never,
  tokens,
  {
    consume: async (key: string) => ({
      allowed: !(isBursting && key.startsWith('website-chat:soft-')),
      retryAfter: 1,
    }),
  } as never,
  { now: () => now } as never,
  {
    receive: async (_store: string, message: { clientMessageId: string }) => {
      const first = !stored.has(message.clientMessageId);
      stored.add(message.clientMessageId);
      return first ? 'stored' : 'duplicate';
    },
    saveDetails: async () => undefined,
  } as never,
  {} as never,
  {
    connection: {
      exists: async (key: string) => (verified.has(key) ? 1 : 0),
      set: async (key: string) => verified.add(key),
    },
  } as never,
  {} as never,
  {
    claim: async () => [],
    presign: async (identity: { visitorId: string }) => {
      if (!verified.has(`website-chat:verified:${identity.visitorId}`) && isBursting)
        throw chatError('WEBSITE_CHAT_BOT_CHECK_FAILED');
      return { uploadId: 'u1', uploadUrl: 'https://store/put', expiresInSeconds: 300 };
    },
  } as never,
  { siteKey: 'site', verify: async (token: string) => token === 'good' } as never,
);

class TestModule {}
Module({
  controllers: [WebsiteChatController],
  providers: [{ provide: WebsiteChatService, useValue: service }],
})(TestModule);

let app: NestFastifyApplication;

beforeAll(async () => {
  app = await NestFactory.create<NestFastifyApplication>(TestModule, new FastifyAdapter(), {
    logger: false,
  });
  app.useGlobalFilters(new AppErrorFilter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

async function visitorToken() {
  const { token } = await tokens.issue(
    { storeId: 'store-1', channelConnectionId: 'conn-1', visitorId: randomUUID() },
    now,
  );
  return token;
}

function post(token: string, origin: string, payload: object) {
  return app.inject({
    method: 'POST',
    url: '/public/website-chat/messages',
    headers: { authorization: `Bearer ${token}`, origin },
    payload,
  });
}

describe('website chat bot check over HTTP', () => {
  it('sends a normal chat with no challenge', async () => {
    isBursting = false;
    const clientMessageId = randomUUID();
    const sent = await post(await visitorToken(), 'https://shop.com', {
      clientMessageId,
      text: 'hi',
      uploadIds: [],
    });
    expect(sent.statusCode).toBe(200);
    expect(stored.has(clientMessageId)).toBe(true);
  });

  it('lets the allowed page read the bot check 403, then stores one message on retry', async () => {
    isBursting = true;
    const token = await visitorToken();
    const clientMessageId = randomUUID();
    const body = { clientMessageId, text: 'hi', uploadIds: [] };

    const first = await post(token, 'https://shop.com', body);
    expect(first.statusCode).toBe(403);
    expect(first.json().error.code).toBe('WEBSITE_CHAT_BOT_CHECK_FAILED');
    expect(first.headers['access-control-allow-origin']).toBe('https://shop.com');
    expect(first.headers.vary).toContain('Origin');
    expect(stored.has(clientMessageId)).toBe(false);

    const wrong = await post(token, 'https://shop.com', { ...body, botCheckToken: 'bad' });
    expect(wrong.json().error.code).toBe('WEBSITE_CHAT_BOT_CHECK_FAILED');
    expect(stored.has(clientMessageId)).toBe(false);

    const retry = await post(token, 'https://shop.com', { ...body, botCheckToken: 'good' });
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toEqual({ stored: true });
    expect(stored.has(clientMessageId)).toBe(true);
    const again = await post(token, 'https://shop.com', { ...body, botCheckToken: 'good' });
    expect(again.json()).toEqual({ stored: false });
    isBursting = false;
  });

  it('lets a photo upload pass the bot check with a token on the retry', async () => {
    isBursting = true;
    const token = await visitorToken();
    const upload = (payload: object) =>
      app.inject({
        method: 'POST',
        url: '/public/website-chat/uploads',
        headers: { authorization: `Bearer ${token}`, origin: 'https://shop.com' },
        payload,
      });
    const body = { contentType: 'image/png', sizeBytes: 10 };
    const refused = await upload(body);
    expect(refused.json().error.code).toBe('WEBSITE_CHAT_BOT_CHECK_FAILED');
    expect((await upload({ ...body, botCheckToken: 'bad' })).statusCode).toBe(403);
    expect((await upload({ ...body, botCheckToken: 'good' })).statusCode).toBe(200);
    isBursting = false;
  });

  it('serves the bot check frame for any embedding origin, and nothing for a bad one', async () => {
    const frame = await app.inject({
      method: 'GET',
      url: '/public/website-chat/bot-check?parent=https%3A%2F%2Fdakly-site.wowapps.io',
    });
    expect(frame.statusCode).toBe(200);
    expect(frame.headers['content-security-policy']).not.toContain('frame-ancestors');
    expect(frame.body).toContain('"parentOrigin":"https://dakly-site.wowapps.io"');
    expect(frame.body).toContain('"siteKey":"site"');

    for (const parent of ['', 'javascript:alert(1)', 'https://shop.com/path', 'not a url'])
      expect(
        (
          await app.inject({
            method: 'GET',
            url: `/public/website-chat/bot-check?parent=${encodeURIComponent(parent)}`,
          })
        ).statusCode,
      ).toBe(404);
  });

  it('gives no access header to a disallowed origin or an invalid token', async () => {
    const body = { clientMessageId: randomUUID(), text: 'hi', uploadIds: [] };
    const evil = await post(await visitorToken(), 'https://evil.com', body);
    expect(evil.json().error.code).toBe('WEBSITE_CHAT_ORIGIN_NOT_ALLOWED');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();

    const forged = await post('not-a-token', 'https://shop.com', body);
    expect(forged.json().error.code).toBe('WEBSITE_CHAT_TOKEN_INVALID');
    expect(forged.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('takes the details of a known visitor only from an allowed page, in a valid shape', async () => {
    const identify = async (token: string, origin: string, payload: object) =>
      app.inject({
        method: 'POST',
        url: '/public/website-chat/identify',
        headers: { authorization: `Bearer ${token}`, origin },
        payload,
      });
    const token = await visitorToken();
    const good = await identify(token, 'https://shop.com', {
      name: 'Rahim Uddin',
      email: 'rahim@example.com',
      phone: '01712345678',
    });
    expect(good.statusCode).toBe(200);
    expect(good.headers['access-control-allow-origin']).toBe('https://shop.com');

    for (const payload of [
      {},
      { name: 'A' },
      { name: 'Rahim 2' },
      { name: '<b>Rahim</b>' },
      { email: 'not-an-email' },
      { phone: '123' },
      { name: 'Rahim', storeId: 'store-2' },
    ])
      expect((await identify(token, 'https://shop.com', payload)).statusCode).toBe(400);

    const evil = await identify(token, 'https://evil.com', { name: 'Rahim' });
    expect(evil.json().error.code).toBe('WEBSITE_CHAT_ORIGIN_NOT_ALLOWED');
    expect(evil.headers['access-control-allow-origin']).toBeUndefined();
    expect((await identify('not-a-token', 'https://shop.com', { name: 'Rahim' })).statusCode).toBe(
      401,
    );
  });
});
