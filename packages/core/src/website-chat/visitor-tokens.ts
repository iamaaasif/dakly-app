import { Inject, Injectable } from '@nestjs/common';

import { loadEnv, type Env } from '../platform/config/env';

const ISSUER = 'dakly-website-chat';
const AUDIENCE = 'dakly-visitor';
export const VISITOR_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const VISITOR_SIGNING_KEY = Symbol('VISITOR_SIGNING_KEY');
// Only used outside production, so a local run needs no setup.
const LOCAL_KEY = Buffer.alloc(32, 'dakly-local-visitor-key');

export type VisitorIdentity = { visitorId: string; storeId: string; channelConnectionId: string };

// The token is the only credential a visitor has. It binds one visitor to one store and one
// website connection, so no later request needs to say which shop it is for.
@Injectable()
export class VisitorTokens {
  constructor(@Inject(VISITOR_SIGNING_KEY) private readonly key: Buffer) {}

  async issue(identity: VisitorIdentity, now: Date): Promise<{ token: string; expiresAt: Date }> {
    const { SignJWT } = await import('jose');
    const issuedAt = Math.floor(now.getTime() / 1000);
    const expiresAt = issuedAt + VISITOR_TOKEN_TTL_SECONDS;
    const token = await new SignJWT({ sid: identity.storeId, cid: identity.channelConnectionId })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(identity.visitorId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .sign(this.key);
    return { token, expiresAt: new Date(expiresAt * 1000) };
  }

  async verify(token: string, now: Date): Promise<VisitorIdentity | undefined> {
    try {
      const { jwtVerify } = await import('jose');
      const { payload } = await jwtVerify(token, this.key, {
        issuer: ISSUER,
        audience: AUDIENCE,
        algorithms: ['HS256'],
        currentDate: now,
        requiredClaims: ['sub', 'sid', 'cid', 'exp'],
      });
      const { sub, sid, cid } = payload;
      if (!sub || typeof sid !== 'string' || typeof cid !== 'string') return undefined;
      return { visitorId: sub, storeId: sid, channelConnectionId: cid };
    } catch {
      return undefined;
    }
  }
}

export function loadVisitorSigningKey(env: Env = loadEnv()): Buffer {
  if (env.WEBSITE_VISITOR_SIGNING_KEY)
    return Buffer.from(env.WEBSITE_VISITOR_SIGNING_KEY, 'base64');
  if (env.NODE_ENV === 'production')
    throw new Error('WEBSITE_VISITOR_SIGNING_KEY is required in production');
  return LOCAL_KEY;
}
