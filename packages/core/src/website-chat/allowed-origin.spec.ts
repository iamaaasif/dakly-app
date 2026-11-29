import { describe, expect, it } from 'vitest';

import { isAllowedOrigin } from './allowed-origin';

describe('isAllowedOrigin', () => {
  const domains = ['shop.com', '*.cdn.shop.com'];

  it('accepts a listed host on any port and scheme http or https', () => {
    expect(isAllowedOrigin('https://shop.com', domains)).toBe(true);
    expect(isAllowedOrigin('http://SHOP.com:8080', domains)).toBe(true);
  });

  it('lets a wildcard cover sub-domains but not the bare domain', () => {
    expect(isAllowedOrigin('https://a.cdn.shop.com', domains)).toBe(true);
    expect(isAllowedOrigin('https://cdn.shop.com', domains)).toBe(false);
  });

  it.each([
    undefined,
    '',
    'null',
    'https://evilshop.com',
    'https://shop.com.evil.com',
    'https://www.shop.com',
    'ftp://shop.com',
    'chrome-extension://shop.com',
  ])('rejects %j', (origin) => {
    expect(isAllowedOrigin(origin, domains)).toBe(false);
  });
});
