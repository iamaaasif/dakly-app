import 'reflect-metadata';
import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppErrorFilter } from '../platform/errors/app-error.filter';
import { VisitorTokens } from './visitor-tokens';
import { WebsiteChatController } from './website-chat.controller';
import { WebsiteChatService } from './website-chat.service';

const now = new Date('2026-11-29T06:00:00Z');
const widget = { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' } as const;
const tokens = new VisitorTokens(Buffer.alloc(32, 'test-key'));
const stored = new Set<string>();
const verified = new Set<string>();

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
  { consume: async () => ({ allowed: true, retryAfter: 1 }) } as never,
  { now: () => now } as never,
  {
    receive: async (_store: string, message: { clientMessageId: string }) => {
      const first = !stored.has(message.clientMessageId);
      stored.add(message.clientMessageId);
      return first ? 'stored' : 'duplicate';
    },
  } as never,
  {} as never,
  {
    connection: {
      exists: async (key: string) => (verified.has(key) ? 1 : 0),
      set: async (key: string) => verified.add(key),
    },
  } as never,
  {} as never,
  { claim: async () => [] } as never,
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
  it('lets the allowed page read the bot check 403, then stores one message on retry', async () => {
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
});
