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

describe('page greetings', () => {
  const parse = (pageGreetings: unknown) =>
    websiteChannelSettingsSchema.safeParse({
      allowedDomains: ['shop.com'],
      widget: { ...widget, pageGreetings },
    });

  it('defaults to none for settings saved before page greetings existed', () => {
    const parsed = websiteChannelSettingsSchema.parse({ allowedDomains: ['shop.com'], widget });
    expect(parsed.widget.pageGreetings).toEqual([]);
  });

  it.each(['/', '/shoes', '/shop/bags', '/shop/*'])('accepts the page %j', (path) => {
    expect(parse([{ path, greeting: 'Hi' }]).success).toBe(true);
  });

  it.each(['shoes', '/a b', '/shoes?x=1', '/shoes#top', '/sh*es', '/*', 'https://shop.com/a'])(
    'refuses the page %j',
    (path) => {
      expect(parse([{ path, greeting: 'Hi' }]).success).toBe(false);
    },
  );

  it('allows 20 pages and refuses 21', () => {
    const rules = (count: number) =>
      Array.from({ length: count }, (_, index) => ({ path: `/p${index}`, greeting: 'Hi' }));
    expect(parse(rules(20)).success).toBe(true);
    expect(parse(rules(21)).success).toBe(false);
  });
});
