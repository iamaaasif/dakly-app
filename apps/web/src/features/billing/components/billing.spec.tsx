// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PlanOverview, PlansResponse } from '@dakly/contracts/billing';
import type { SessionContext } from '@dakly/contracts/sessions';

import { BillingScreen } from './billing-screen';
import { PlansScreen } from './plans-screen';
import { sessionContextKey } from '@/lib/session-context';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const overview: PlanOverview = {
  planCode: 'growth',
  planName: 'Growth',
  status: 'active',
  billingCycle: 'monthly',
  pendingBillingCycle: null,
  pricePoisha: 349_000,
  catalogueMonthlyPricePoisha: 349_000,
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
    total: 700,
    fromPlan: 500,
    purchased: 200,
    planAllowance: 2_000,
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
      limits: { seats: 1, ai_credits: 25 },
    },
    {
      code: 'growth',
      name: 'Growth',
      monthlyPricePoisha: 349_000,
      quarterlyPricePoisha: 942_300,
      yearlyPricePoisha: 3_490_000,
      trialDays: 14,
      limits: { customers: 10_000, ai_credits: 500 },
    },
    {
      code: 'starter',
      name: 'Starter',
      monthlyPricePoisha: 149_000,
      quarterlyPricePoisha: 402_300,
      yearlyPricePoisha: 1_490_000,
      trialDays: 14,
      limits: { customers: 2_000, ai_credits: 100, seats: 3 },
    },
    {
      code: 'pro',
      name: 'Pro',
      monthlyPricePoisha: 799_000,
      quarterlyPricePoisha: 2_157_300,
      yearlyPricePoisha: 7_990_000,
      trialDays: 14,
      limits: { customers: 20_000 },
    },
  ],
};

function show(
  record: (path: string, method: string, body?: string) => void = () => undefined,
  view = 'overview',
  baseOverview = overview,
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      record(path, init?.method ?? 'GET', init?.body as string | undefined);
      const responses = {
        '/plans': plans,
        '/invoices': { invoices: [], nextCursor: null },
        '/ai-credit-packs': { packs: [], custom: null, gateways: [], vatRateBasisPoints: 0 },
        '/subscription-payment': { redirectUrl: '#nagad' },
        '/subscription-payment/upgrade-quote': {
          periodEnd: overview.periodEnd,
          remainingPricePoisha: 160_000,
          unusedCreditPoisha: 70_000,
          vatPoisha: 13_500,
          amountPoisha: 103_500,
        },
        '/plan-change': {
          pendingPlanCode: null,
          pendingBillingCycle:
            JSON.parse(String(init?.body ?? '{}')).billingCycle === 'monthly' ? null : 'quarterly',
          effectiveAt: overview.periodEnd,
          nextBillPoisha: 942300,
        },
      };
      const payload =
        Object.entries(responses).find(([suffix]) => path.split('?')[0]?.endsWith(suffix))?.[1] ??
        baseOverview;
      return Response.json(payload, {
        headers: { 'x-session-context': 'verified' },
      });
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: {
      storeId: 'shop',
      name: 'Shop',
      canViewBilling: true,
      canTransferOwnership: true,
    },
    contextTag: 'verified',
    hasMemberships: true,
  } as SessionContext);
  return render(
    <QueryClientProvider client={client}>
      {view === 'plans' ? <PlansScreen /> : <BillingScreen />}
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
    expect(await screen.findByText('· ৳3,490 / month')).toBeTruthy();
    expect(screen.getByText('Next bill ৳4,013.50 including VAT')).toBeTruthy();
    expect(screen.getByText(/Renews Dec 1, 2026 · One-time payment link/)).toBeTruthy();
  });

  it('shows one AI credit pool with the plan and purchased parts', async () => {
    show();
    expect(await screen.findByText('700')).toBeTruthy();
    expect(
      screen.getByText('500 from your plan · 200 purchased · Plan resets Dec 1, 2026'),
    ).toBeTruthy();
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
    show(undefined, 'plans');
    expect(await screen.findByRole('button', { name: 'Downgrade to Free' })).toBeTruthy();
    expect(screen.getByText('500 AI credits per billing period')).toBeTruthy();
  });

  it('explains the renewal date and new limits before scheduling a downgrade', async () => {
    const sent: unknown[] = [];
    show((path, method, body) => {
      if (path.endsWith('/plan-change') && method === 'POST' && body) sent.push(JSON.parse(body));
    }, 'plans');
    const downgrade = await screen.findByRole('button', { name: 'Downgrade to Free' });
    await userEvent.click(downgrade);

    const dialog = screen.getByRole('dialog', { name: 'Downgrade to Free?' });
    expect(within(dialog).getByText('Your current period ends on Dec 1, 2026.')).toBeTruthy();
    expect(within(dialog).getByText(/No renewal payment is needed/)).toBeTruthy();
    expect(within(dialog).getByText(/1 team seat/)).toBeTruthy();
    expect(within(dialog).getByText(/25 AI credits per billing period/)).toBeTruthy();
    expect(sent).toEqual([]);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(sent).toEqual([]);

    await userEvent.click(downgrade);
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Downgrade to Free?' })).getByRole('button', {
        name: 'Schedule downgrade',
      }),
    );
    await waitFor(() => expect(sent).toEqual([{ planCode: 'free', billingCycle: 'monthly' }]));
  });

  it('names the selected cycle and verified payment when a paid renewal is overdue', async () => {
    show(undefined, 'plans', { ...overview, status: 'past_due' });
    await userEvent.click(await screen.findByRole('button', { name: /Quarterly/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Downgrade to Starter' }));
    const dialog = screen.getByRole('dialog', { name: 'Downgrade to Starter?' });
    expect(within(dialog).getByText(/last period ended on Dec 1, 2026/)).toBeTruthy();
    expect(within(dialog).getByText(/quarterly period starts after Dakly verifies/)).toBeTruthy();
    expect(within(dialog).getByText(/100 AI credits per billing period/)).toBeTruthy();
  });

  it('does not promise immediate renewal to Free from a past-due plan', async () => {
    show(undefined, 'plans', { ...overview, status: 'past_due' });
    await userEvent.click(await screen.findByRole('button', { name: 'Downgrade to Free' }));
    const dialog = screen.getByRole('dialog', { name: 'Downgrade to Free?' });
    expect(within(dialog).getByText(/does not resolve the overdue renewal/)).toBeTruthy();
    expect(within(dialog).queryByText(/No renewal payment is needed/)).toBeNull();
  });

  it('shows the server quote and sends the confirmed upgrade to Nagad', async () => {
    const sent: unknown[] = [];
    show(
      (path, method, body) => {
        if (path.endsWith('/subscription-payment') && method === 'POST' && body)
          sent.push(JSON.parse(body));
      },
      'plans',
      { ...overview, planCode: 'retired-growth' },
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Upgrade to Pro' }));
    const dialog = screen.getByRole('dialog', { name: 'Upgrade to Pro' });
    expect(await within(dialog).findByText('Due today')).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: /Pay.*1,035/ }));
    await waitFor(() =>
      expect(sent).toEqual([
        { gateway: 'nagad', upgradePlanCode: 'pro', maximumAmountPoisha: 103_500 },
      ]),
    );
  });

  it('uses live cycle prices and schedules a quarterly plan change', async () => {
    const sent: unknown[] = [];
    show((path, method, body) => {
      if (path.endsWith('/plan-change') && method === 'POST' && body) sent.push(JSON.parse(body));
    }, 'plans');
    const quarterly = await screen.findByRole('button', { name: /Quarterly/ });
    expect(within(quarterly).getByText('Save 10%')).toBeTruthy();
    await userEvent.click(quarterly);
    expect(screen.getByText('৳9,423')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Switch to quarterly' }));
    expect(
      await screen.findByText(/Growth · Quarterly · Effective Dec 1, 2026 · Next bill ৳9,423/),
    ).toBeTruthy();
    expect(sent).toEqual([{ planCode: 'growth', billingCycle: 'quarterly' }]);
    const yearly = screen.getByRole('button', { name: /Yearly/ });
    expect(within(yearly).getByText('Save 20%')).toBeTruthy();
    await userEvent.click(yearly);
    expect(screen.getByText('৳34,900')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Keep current plan' }));
    await waitFor(() => expect(screen.queryByText(/Quarterly · Effective/)).toBeNull());
    expect(sent[1]).toEqual({ planCode: 'growth', billingCycle: 'monthly' });
  });
});
