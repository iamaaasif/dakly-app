// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { CustomerCapacityNotice } from './customer-capacity-notice';
import { sessionContextKey } from '@/lib/session-context';

function show({
  used,
  allowance,
  canViewBilling = true,
}: {
  used: number;
  allowance: number;
  canViewBilling?: boolean;
}) {
  const fetch = vi.fn(async () =>
    Response.json(
      { usage: [{ key: 'customers', used, allowance }] },
      { headers: { 'x-session-context': 'verified' } },
    ),
  );
  vi.stubGlobal('fetch', fetch);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: { canViewBilling },
  });
  render(
    <QueryClientProvider client={client}>
      <CustomerCapacityNotice />
    </QueryClientProvider>,
  );
  return { fetch, client };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  { used: 800, display: '800' },
  { used: 1_060, display: '1,060' },
])('links to usage at or above 80 percent ($used saved)', async ({ used, display }) => {
  show({ used, allowance: 1_000 });
  const link = await screen.findByRole('link', { name: 'View plan usage' });
  expect(link.getAttribute('href')).toBe('/billing/usage');
  expect(screen.getByText(`${display} saved · 1,000 included in your plan`)).toBeTruthy();
});

it.each([
  { used: 799, allowance: 1_000 },
  { used: 1_060, allowance: 0 },
])('stays hidden below 80 percent or without a defined limit', async ({ used, allowance }) => {
  const { client } = show({ used, allowance });
  await waitFor(() =>
    expect(client.getQueryData(['billing', 'verified', 'overview'])).toBeDefined(),
  );
  expect(screen.queryByRole('link', { name: 'View plan usage' })).toBeNull();
});

it('keeps billing data unrequested for members without billing access', () => {
  const { fetch } = show({ used: 900, allowance: 1_000, canViewBilling: false });
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByRole('link', { name: 'View plan usage' })).toBeNull();
});
