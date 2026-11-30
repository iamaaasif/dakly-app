// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionContext } from '@dakly/contracts/sessions';

import { CreditTopUp } from './credit-top-up';
import { sessionContextKey } from '@/lib/session-context';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
const quoteId = 'df392876-9994-4c9a-bac6-9ed6a67b43e1';
const purchaseId = 'afb0a465-0603-492d-832f-d4ab4ab4566d';

function show(expiresAt: string) {
  const requests: { path: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
    if (options?.body) requests.push({ path, body: JSON.parse(String(options.body)) });
    const responses = {
      '/ai-credit-packs': {
        packs: [{ id: 'small', name: 'Small', credits: 900, pricePoisha: 35000 }],
        custom: { minPoisha: 20000, maxPoisha: 500000, stepPoisha: 10000, creditsPerStep: 175 },
        vatRateBasisPoints: 0,
        gateways: ['nagad'],
      },
      '/ai-credit-quotes': {
        quoteId,
        subtotalPoisha: 74000,
        vatPoisha: 0,
        totalPoisha: 74000,
        credits: 1111,
        expiresAt,
      },
    };
    const data = Object.entries(responses).find(([suffix]) => path.endsWith(suffix))?.[1] ?? {
      id: purchaseId,
      status: 'pending',
      redirectUrl: null,
    };
    return Response.json(data, { headers: { 'x-session-context': 'verified' } });
  });
  const client = new QueryClient();
  client.setQueryData(sessionContextKey, {
    user: { id: 'owner', name: 'Owner' },
    hasMemberships: true,
    contextTag: 'verified',
    currentStore: { storeId: 'shop', name: 'Shop', canViewBilling: true },
  } as SessionContext);
  render(
    <QueryClientProvider client={client}>
      <CreditTopUp available />
    </QueryClientProvider>,
  );
  return requests;
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockClear();
});

describe('AI credit top-ups', () => {
  it('quotes the entered amount and starts Nagad using the server quote', async () => {
    const requests = show(new Date(Date.now() + 60000).toISOString());
    await userEvent.click(await screen.findByRole('radio', { name: /Enter your own amount/ }));
    await userEvent.type(screen.getByLabelText('How much do you want to pay?'), '700');
    await userEvent.click(screen.getByRole('button', { name: 'Review top-up' }));
    const confirmation = within(
      await screen.findByRole('dialog', { name: 'Confirm AI credit top-up' }),
    );
    expect(confirmation.getByText('1,111 AI credits')).toBeTruthy();
    expect(confirmation.queryByText('VAT')).toBeNull();
    expect(confirmation.getByRole('radio', { name: /bKash/ }).hasAttribute('disabled')).toBe(true);
    expect(confirmation.getByRole('radio', { name: /Bangla QR/ }).hasAttribute('disabled')).toBe(
      true,
    );
    await userEvent.click(confirmation.getByRole('button', { name: 'Pay ৳740 with Nagad' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/billing/ai-credits/${purchaseId}`));
    expect(requests).toEqual([
      { path: '/api/billing/ai-credit-quotes', body: { amountPoisha: 70000 } },
      { path: '/api/billing/ai-credit-purchases', body: { quoteId, gateway: 'nagad' } },
    ]);
  });

  it('prevents checkout when the quote expires', async () => {
    const requests = show(new Date(Date.now() - 60000).toISOString());
    await userEvent.click(await screen.findByRole('button', { name: 'Review top-up' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/quote expired/);
    expect(screen.getByRole('button', { name: /Pay.*with Nagad/ }).hasAttribute('disabled')).toBe(
      true,
    );
    expect(requests).toEqual([
      { path: '/api/billing/ai-credit-quotes', body: { packId: 'small' } },
    ]);
  });
});
