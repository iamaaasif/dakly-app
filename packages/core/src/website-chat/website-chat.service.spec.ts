import { describe, expect, it } from 'vitest';

import { AppError } from '../platform/errors/app-error';
import type { WebsiteChannelService } from '../website-channel/website-channel.service';
import { VisitorTokens } from './visitor-tokens';
import { WebsiteChatService } from './website-chat.service';

const key = `dk_site_${'a'.repeat(32)}`;
const widget = { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' } as const;
const now = new Date('2026-11-29T06:00:00Z');

function site(storeId: string, channelConnectionId: string) {
  return {
    storeId,
    channelConnectionId,
    isAiLive: false,
    allowedDomains: ['shop.com'],
    widget,
    siteKeyHint: 'aaaa',
    widgetSeenAt: null,
    createdAt: now.toISOString(),
  };
}

function build(options: { allowed?: boolean } = {}) {
  const seen: string[] = [];
  const channels = {
    recordWidgetSeen: async (_storeId: string, connectionId: string) => {
      seen.push(connectionId);
    },
    resolveSiteKey: async (siteKey: string) => (siteKey === key ? site('store-1', 'conn-1') : null),
  } as unknown as WebsiteChannelService;
  const limiter = { consume: async () => ({ allowed: options.allowed ?? true, retryAfter: 1 }) };
  const tokens = new VisitorTokens(Buffer.alloc(32, 'test-key'));
  const service = new WebsiteChatService(
    channels,
    tokens,
    limiter as never,
    { now: () => now } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    null,
  );
  return { service, tokens, seen };
}

async function code(work: Promise<unknown>) {
  return work.then(
    () => 'ok',
    (error: unknown) => (error instanceof AppError ? error.code : 'other'),
  );
}

describe('website chat session', () => {
  it('starts a session for an allowed site and signs the store and connection into the token', async () => {
    const { service, tokens, seen } = build();
    const session = await service.startSession({ siteKey: key }, 'https://shop.com', '1.1.1.1');
    expect(seen).toEqual(['conn-1']);
    expect(session.widget.greeting).toBe('Hi');
    expect(session.isAiLive).toBe(false);
    expect(await tokens.verify(session.visitorToken, now)).toMatchObject({
      storeId: 'store-1',
      channelConnectionId: 'conn-1',
    });
  });

  it('refuses a site that is not in the allowed domains, a missing origin and an unknown key', async () => {
    const { service, seen } = build();
    expect(await code(service.startSession({ siteKey: key }, 'https://evil.com', 'ip'))).toBe(
      'WEBSITE_CHAT_ORIGIN_NOT_ALLOWED',
    );
    expect(await code(service.startSession({ siteKey: key }, undefined, 'ip'))).toBe(
      'WEBSITE_CHAT_ORIGIN_NOT_ALLOWED',
    );
    expect(
      await code(
        service.startSession({ siteKey: `dk_site_${'b'.repeat(32)}` }, 'https://shop.com', 'ip'),
      ),
    ).toBe('WEBSITE_CHAT_NOT_FOUND');
    expect(seen).toEqual([]);
  });

  it('keeps the visitor for a returning token and ignores a token from another shop', async () => {
    const { service, tokens } = build();
    const first = await service.startSession({ siteKey: key }, 'https://shop.com', 'ip');
    const firstId = (await tokens.verify(first.visitorToken, now))!.visitorId;
    const again = await service.startSession(
      { siteKey: key, visitorToken: first.visitorToken },
      'https://shop.com',
      'ip',
    );
    expect((await tokens.verify(again.visitorToken, now))!.visitorId).toBe(firstId);

    const foreign = (
      await tokens.issue(
        { visitorId: 'v-x', storeId: 'store-2', channelConnectionId: 'conn-2' },
        now,
      )
    ).token;
    const fresh = await service.startSession(
      { siteKey: key, visitorToken: foreign },
      'https://shop.com',
      'ip',
    );
    const identity = (await tokens.verify(fresh.visitorToken, now))!;
    expect(identity.visitorId).not.toBe('v-x');
    expect(identity.storeId).toBe('store-1');
  });

  it('answers too many requests when the address is over its limit', async () => {
    const { service } = build({ allowed: false });
    expect(await code(service.startSession({ siteKey: key }, 'https://shop.com', 'ip'))).toBe(
      'WEBSITE_CHAT_RATE_LIMITED',
    );
  });
});
