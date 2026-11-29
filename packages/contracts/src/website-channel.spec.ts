import { describe, expect, it } from 'vitest';

import { websiteChannelSettingsSchema } from './website-channel';

const widget = { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' } as const;

describe('website channel settings', () => {
  it('lowercases host names and accepts a wildcard', () => {
    const parsed = websiteChannelSettingsSchema.parse({
      allowedDomains: [' Shop.COM ', '*.shop.com'],
      widget,
    });
    expect(parsed.allowedDomains).toEqual(['shop.com', '*.shop.com']);
  });

  it.each(['https://shop.com', 'shop.com/path', 'shop.com:8080', '', 'a b.com'])(
    'refuses %j as a domain',
    (domain) => {
      expect(
        websiteChannelSettingsSchema.safeParse({ allowedDomains: [domain], widget }).success,
      ).toBe(false);
    },
  );

  it('needs at least one domain and a six digit colour', () => {
    expect(websiteChannelSettingsSchema.safeParse({ allowedDomains: [], widget }).success).toBe(
      false,
    );
    expect(
      websiteChannelSettingsSchema.safeParse({
        allowedDomains: ['shop.com'],
        widget: { ...widget, color: 'green' },
      }).success,
    ).toBe(false);
  });
});
