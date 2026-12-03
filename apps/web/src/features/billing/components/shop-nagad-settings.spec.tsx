// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { SessionContext } from '@dakly/contracts/sessions';

import { ShopNagadSettings } from './shop-nagad-settings';
import { sessionContextKey } from '@/lib/session-context';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Shop Nagad settings', () => {
  it('opens blank credentials for the selected account and preserves its mode', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.open = false;
    };
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(sessionContextKey, {
      user: { id: 'owner', name: 'Owner' },
      currentStore: { storeId: 'shop', name: 'Shop', canTransferOwnership: true },
      contextTag: 'verified',
      hasMemberships: true,
    } as SessionContext);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          {
            accounts: [{ id: 'sandbox-account', mode: 'sandbox', status: 'needs_attention' }],
            callbackUrl: 'https://shop.example.test/api/webhooks/payments/nagad',
          },
          { headers: { 'x-session-context': 'verified' } },
        ),
      ),
    );
    render(
      <QueryClientProvider client={queryClient}>
        <ShopNagadSettings />
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Replace Sandbox keys' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Replace Sandbox Nagad keys' }));
    expect((dialog.getByLabelText('Merchant private key') as HTMLTextAreaElement).value).toBe('');
    expect(dialog.queryByRole('combobox')).toBeNull();
    expect(dialog.getByText(/Recreate payment links/)).toBeTruthy();
  });
});
