import { describe, expect, it } from 'vitest';

import { greetingForPage } from './page-greeting';

const widget = {
  color: '#1a7f5a',
  greeting: 'Hi! How can we help?',
  hoursMessage: '',
  position: 'right' as const,
  pageGreetings: [
    { path: '/shoes', greeting: 'Looking for shoes?' },
    { path: '/shop/*', greeting: 'Ask us about anything in the shop' },
    { path: '/shop/bags', greeting: 'Our bags come in 5 colours' },
    { path: '/', greeting: 'Welcome to our shop' },
  ],
};

describe('greetingForPage', () => {
  it('uses the exact page, ignoring a trailing slash', () => {
    expect(greetingForPage(widget, '/shoes')).toBe('Looking for shoes?');
    expect(greetingForPage(widget, '/shoes/')).toBe('Looking for shoes?');
    expect(greetingForPage(widget, '/')).toBe('Welcome to our shop');
  });

  it('uses a section rule for pages below it, and the page rule over the section rule', () => {
    expect(greetingForPage(widget, '/shop/shirts/blue')).toBe('Ask us about anything in the shop');
    expect(greetingForPage(widget, '/shop')).toBe('Ask us about anything in the shop');
    expect(greetingForPage(widget, '/shop/bags')).toBe('Our bags come in 5 colours');
  });

  it('keeps the usual greeting elsewhere, for a lookalike path and for a saved copy with no list', () => {
    expect(greetingForPage(widget, '/shoes-sale')).toBe('Hi! How can we help?');
    expect(greetingForPage(widget, '/shopping')).toBe('Hi! How can we help?');
    const old = { ...widget, pageGreetings: undefined } as never;
    expect(greetingForPage(old, '/shoes')).toBe('Hi! How can we help?');
  });
});
