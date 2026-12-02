import { describe, expect, it } from 'vitest';

import { VISITOR_TOKEN_TTL_SECONDS, VisitorTokens } from './visitor-tokens';

const identity = { visitorId: 'v1', storeId: 's1', channelConnectionId: 'c1' };
const now = new Date('2026-11-29T00:00:00Z');

describe('visitor tokens', () => {
  it('round-trips an identity and expires', async () => {
    const tokens = new VisitorTokens(Buffer.alloc(32, 'test-key'));
    const { token, expiresAt } = await tokens.issue(identity, now);
    expect(await tokens.verify(token, now)).toEqual(identity);
    expect(expiresAt.getTime() - now.getTime()).toBe(VISITOR_TOKEN_TTL_SECONDS * 1000);
    expect(await tokens.verify(token, new Date(expiresAt.getTime() + 1000))).toBeUndefined();
  });

  it('rejects a changed token and garbage', async () => {
    const tokens = new VisitorTokens(Buffer.alloc(32, 'test-key'));
    const { token } = await tokens.issue(identity, now);
    const [header, , signature] = token.split('.');
    const forged = Buffer.from(
      JSON.stringify({ sub: 'v1', sid: 'other-store', cid: 'c1', iss: 'dakly-website-chat' }),
    ).toString('base64url');
    expect(await tokens.verify(`${header}.${forged}.${signature}`, now)).toBeUndefined();
    expect(await tokens.verify('not-a-token', now)).toBeUndefined();
  });
});
