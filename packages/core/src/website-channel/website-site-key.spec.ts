import { describe, expect, it } from 'vitest';

import { generateSiteKey, hashSiteKey, siteKeyHint } from './website-site-key';

describe('website site key', () => {
  it('makes a different key each time and a stable hash for one key', () => {
    const first = generateSiteKey();
    expect(first).toMatch(/^dk_site_[A-Za-z0-9_-]{32}$/);
    expect(generateSiteKey()).not.toBe(first);
    expect(hashSiteKey(first)).toBe(hashSiteKey(first));
    expect(hashSiteKey(first)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('does not put the key in its hash or hint', () => {
    const key = generateSiteKey();
    expect(hashSiteKey(key)).not.toContain(key.slice(8));
    expect(siteKeyHint(key)).toHaveLength(4);
  });
});
