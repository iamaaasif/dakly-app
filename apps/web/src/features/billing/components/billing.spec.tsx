// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlanOverview, PlansResponse } from '@dakly/contracts/billing';
import type { SessionContext } from '@dakly/contracts/sessions';

import { BillingScreen } from './billing-screen';
import { sessionContextKey } from '@/lib/session-context';

const overview: PlanOverview = {
  planCode: 'growth',
  planName: 'Growth',
  status: 'active',
  billingCycle: 'monthly',
  pendingBillingCycle: null,
  pricePoisha: 349_000,
  vatRateBasisPoints: 1500,
  nextBillPoisha: 401_350,
  trialEndsAt: null,
  periodStart: '2026-11-01T00:00:00Z',
  periodEnd: '2026-12-01T00:00:00Z',
  isCancellationScheduled: false,
  pendingPlanName: null,
  renewalMethod: 'bkash_agreement',
  usage: [
    { key: 'customers', used: 2_486, allowance: 10_000 },
    { key: 'seats', used: 5, allowance: 5 },
  ],
  aiCredits: {
    total: 0,
    fromPlan: 0,
    purchased: 0,
    planAllowance: 0,
    planResetsAt: '2026-12-01T00:00:00Z',
  },
};
const plans: PlansResponse = {
  recommendations: {},
  plans: [
    {
      code: 'free',
      name: 'Free',
      monthlyPricePoisha: 0,
      quarterlyPricePoisha: 0,
      yearlyPricePoisha: 0,
      trialDays: 0,
      limits: {},
    },
    {
      code: 'growth',
      name: 'Growth',
      monthlyPricePoisha: 349_000,
      quarterlyPricePoisha: 942_300,
      yearlyPricePoisha: 3_490_000,
      trialDays: 14,
      limits: { customers: 10_000 },
    },
  ],
};

function show(record: (path: string, method: string) => void = () => undefined) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      record(path, init?.method ?? 'GET');
      return Response.json(path.endsWith('/plans') ? plans : overview, {
        headers: { 'x-session-context': 'verified' },
      });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop', canViewBilling: true },
    contextTag: 'verified',
    hasMemberships: true,
  } as SessionContext);
  return render(
    <QueryClientProvider client={client}>
      <BillingScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  // jsdom has no modal dialogs.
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
});

describe('Plan and usage', () => {
  it('shows the plan, the next bill with VAT and who pays', async () => {
    show();
    expect(await screen.findByText('৳3,490 a month + VAT')).toBeTruthy();
    expect(screen.getByText('৳4,013.50 on Dec 1, 2026')).toBeTruthy();
    expect(screen.getByText('bKash auto-pay')).toBeTruthy();
  });

  it('asks before cancelling and sends the change to the server', async () => {
    const sent: { path: string; method: string }[] = [];
    show((path, method) => sent.push({ path, method }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel plan' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Cancel your plan?' })).getByRole('button', {
        name: 'Cancel plan',
      }),
    );
    await waitFor(() =>
      expect(sent).toContainEqual({ path: '/api/billing/cancel', method: 'POST' }),
    );
  });

  it('offers a downgrade to a cheaper plan', async () => {
    show();
    expect(await screen.findByRole('button', { name: 'Downgrade to Free' })).toBeTruthy();
  });

  it('warns when a limit is reached and switches plan prices to yearly', async () => {
    show();
    expect(await screen.findByText('You have used all of it.')).toBeTruthy();
    expect(screen.getByText('2,486 of 10,000')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Yearly' }));
    expect(screen.getByText('৳34,900')).toBeTruthy();
  });
});
