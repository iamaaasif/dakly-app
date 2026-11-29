import { randomBytes } from 'node:crypto';

import { hashToken } from '../platform/crypto/token-hash';

const KEY_PREFIX = 'dk_site_';

export function generateSiteKey(): string {
  return `${KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
}

// The hash is the lookup value stored as the connection's external account id.
export function hashSiteKey(siteKey: string): string {
  return hashToken(siteKey).toString('hex');
}

export function siteKeyHint(siteKey: string): string {
  return siteKey.slice(-4);
}
