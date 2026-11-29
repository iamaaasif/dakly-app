// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { ContentStudioTabs } from './content-studio-tabs';
import { sessionContextKey } from '@/lib/session-context';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/content-studio',
  useSearchParams: () => new URLSearchParams(),
}));

function show(nextCursor: string | null) {
  vi.stubGlobal('fetch', async () =>
    Response.json(
      {
        items: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
        nextCursor,
      },
      { headers: { 'x-session-context': 'verified' } },
    ),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: { canViewSocial: true },
  });
  render(
    <QueryClientProvider client={client}>
      <ContentStudioTabs tab="create" />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows how many pieces the Library holds', async () => {
  show(null);
  expect(await screen.findByRole('link', { name: /Library \(3\)/ })).toBeTruthy();
});

it('adds a plus when more pieces are still to load', async () => {
  show('cursor');
  expect(await screen.findByRole('link', { name: /Library \(3\+\)/ })).toBeTruthy();
});
