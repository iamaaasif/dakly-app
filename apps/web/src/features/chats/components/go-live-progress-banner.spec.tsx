// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SessionContext } from '@dakly/contracts/sessions';

import { GoLiveProgressBanner } from './go-live-progress-banner';
import { sessionContextKey } from '@/lib/session-context';

const headers = { 'x-session-context': 'verified' };
const question = { question: 'Kurti M size koto?', expectedAnswer: '৳1,850' };
const channel = {
  id: 'c1',
  kind: 'facebook_page',
  displayName: 'Page',
  externalAccountId: '1',
  status: 'active',
  isAiLive: false,
  tokenExpiresAt: null,
  connectedAt: '2026-11-01T00:00:00.000Z',
  disconnectedAt: null,
};

function serve(isAiLive: boolean) {
  vi.stubGlobal('fetch', async (path: string) => {
    if (path.includes('/channel-connections'))
      return Response.json({ items: [{ ...channel, isAiLive }] }, { headers });
    if (path.includes('/test-questions'))
      return Response.json({ questions: [question, question, question] }, { headers });
    return Response.json({ handoverRulesSaved: true }, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop' },
    contextTag: 'verified',
    hasMemberships: true,
  } as SessionContext);
  render(
    <QueryClientProvider client={client}>
      <GoLiveProgressBanner />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Go live progress banner', () => {
  it('counts the steps done and links to the Go live tab while no channel is live', async () => {
    serve(false);
    expect(await screen.findByText('Not live yet, 2 of 3 done')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go live' }).getAttribute('href')).toBe(
      '/ai-agent?tab=go-live',
    );
  });

  it('shows nothing once a channel is live', async () => {
    serve(true);
    await vi.waitFor(() => expect(screen.queryByText(/Not live yet/)).toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(/Not live yet/)).toBeNull();
  });
});
