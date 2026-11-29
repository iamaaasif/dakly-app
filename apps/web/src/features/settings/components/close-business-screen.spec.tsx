// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { CloseBusinessScreen } from './close-business-screen';
import { sessionContextKey } from '@/lib/session-context';

function show(canCloseStore: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: { canCloseStore, canViewStoreSettings: true },
  });
  render(
    <QueryClientProvider client={client}>
      <CloseBusinessScreen />
    </QueryClientProvider>,
  );
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('keeps Close business off until the exact store name is typed, then shows the deletion date', async () => {
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      postMessage() {}
      close() {}
    },
  );
  let closed = false;
  const verified = { headers: { 'x-session-context': 'verified' } };
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/store/closure') && init.method === 'POST') {
      closed = true;
      return Response.json(
        { status: 'closing', deleteAfter: '2026-12-29T00:00:00.000Z' },
        verified,
      );
    }
    if (url.endsWith('/store/closure'))
      return Response.json(
        closed
          ? { status: 'closing', deleteAfter: '2026-12-29T00:00:00.000Z' }
          : { status: 'active', deleteAfter: null },
        verified,
      );
    return Response.json({ id: 'shop', name: 'Rina Fashion', extensions: [] }, verified);
  });
  show(true);

  const button = await screen.findByRole('button', { name: 'Close business' });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  await userEvent.type(screen.getByLabelText(/to confirm/), 'rina fashion');
  expect((button as HTMLButtonElement).disabled).toBe(true);
  await userEvent.clear(screen.getByLabelText(/to confirm/));
  await userEvent.type(screen.getByLabelText(/to confirm/), 'Rina Fashion');
  await userEvent.click(button);

  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('Dec 29, 2026'));
});

it('tells a member who is not the Owner that only the Owner can close the business', () => {
  show(false);

  expect(screen.getByRole('status').textContent).toBe('Only the Owner can close the business.');
});
