// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import type { SessionContext } from '@dakly/contracts/sessions';

import { CampaignBuilder } from './campaign-builder';
import { sessionContextKey } from '@/lib/session-context';

// Retain coverage of the parked SMS editor with the channel enabled.
vi.mock('@/lib/messaging-channels', () => ({ smsAvailable: true }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/campaigns/new',
  useSearchParams: () => new URLSearchParams(),
}));

const pieceId = '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e90';

function show(pieceStatus = 200) {
  const posted: unknown[] = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const headers = { 'x-session-context': 'verified' };
    if (url.includes(`/content-pieces/${pieceId}`)) {
      return pieceStatus === 200
        ? Response.json({ id: pieceId, body: 'Winter sale: 15% off silk scarves' }, { headers })
        : Response.json(
            { error: { code: 'CONTENT_PIECE_NOT_FOUND', message: 'Gone' } },
            { status: 404, headers },
          );
    }
    if (init?.method === 'POST') {
      posted.push(JSON.parse(String(init.body)));
      return Response.json({ id: 'new-draft' }, { headers });
    }
    return Response.json({ items: [], nextCursor: null }, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop', canEditCampaigns: true },
    contextTag: 'verified',
    hasMemberships: true,
  } as unknown as SessionContext);
  render(
    <QueryClientProvider client={client}>
      <CampaignBuilder startingPieceId={pieceId} />
    </QueryClientProvider>,
  );
  return posted;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('creates the SMS draft with the saved writing as its message', async () => {
  const posted = show();
  const user = userEvent.setup();
  expect(await screen.findByText(/saved writing will be the message/)).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Create SMS' }));
  await user.type(screen.getByLabelText('Campaign name'), 'Winter sale');
  await user.click(screen.getByRole('button', { name: 'Save draft' }));
  await waitFor(() => expect(posted).toHaveLength(1));
  expect(posted[0]).toMatchObject({
    channel: 'sms',
    name: 'Winter sale',
    content: { text: 'Winter sale: 15% off silk scarves' },
  });
});

it('says so when the saved writing cannot load, and still lets the shop write a message', async () => {
  show(404);
  expect(await screen.findByText(/could not load/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Create SMS' })).toBeTruthy();
});
