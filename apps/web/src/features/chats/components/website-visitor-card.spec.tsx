// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { WebsiteVisitorCard } from './website-visitor-card';

afterEach(cleanup);

const identity = {
  id: 'i1',
  channel: 'website' as const,
  channelConnectionId: 'c1',
  profileName: null,
  firstSeenAt: '2026-11-01T05:00:00.000Z',
};

it('shows when the visitor first came and the page they last wrote from', () => {
  render(
    <WebsiteVisitorCard identities={[{ ...identity, lastPageUrl: 'https://shop.com/shoes' }]} />,
  );
  expect(screen.getByText(/First seen 1 Nov 2026/)).toBeTruthy();
  expect(screen.getByText('Last page: https://shop.com/shoes')).toBeTruthy();
});

it('shows nothing for a contact with no website identity', () => {
  const { container } = render(
    <WebsiteVisitorCard
      identities={[{ ...identity, channel: 'messenger' as const, lastPageUrl: null }]}
    />,
  );
  expect(container.textContent).toBe('');
});
