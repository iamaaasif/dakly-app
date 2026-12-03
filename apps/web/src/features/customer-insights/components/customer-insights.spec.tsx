// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CustomerInsightsResponse } from '@dakly/contracts/customer-insights';
import type { SessionContext } from '@dakly/contracts/sessions';

import { CustomerInsightsScreen } from './customer-insights-screen';
import { sessionContextKey } from '@/lib/session-context';

const urlPush = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: urlPush }),
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  urlPush.mockReset();
});

const ready: CustomerInsightsResponse = {
  source: 'all',
  periodStart: '2026-08-31',
  periodEnd: '2026-11-28',
  ordersInPeriod: 240,
  kpis: { repeatPurchasePercent: 40, usualGapDays: 21, averageSpendPoisha: 85000 },
  ready: true,
  insights: [
    {
      id: '7d0f8a52-4c7e-4b8e-9a51-0e6f3f0b2c11',
      kind: 'loyalty_steps',
      figures: {
        kind: 'loyalty_steps',
        buyers: 100,
        reachedSecond: 40,
        reachedThird: 20,
        reachedFifth: 5,
      },
      factText: '40 of 100 buyers ordered a second time.',
      tipText: 'Message first-time buyers a week after delivery.',
      builtAt: '2026-11-29T01:00:00Z',
    },
  ],
};

function serve(body: CustomerInsightsResponse, hideFails = false) {
  const paths: string[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    paths.push(
      `${init.method ?? 'GET'} ${new URL(url, 'http://web.test').pathname.replace(/^\/api/, '')}`,
    );
    if (init.method === 'POST' && hideFails)
      return Response.json(
        { code: 'INSIGHT_NOT_FOUND', message: 'That insight is gone.' },
        { status: 404, headers: { 'x-session-context': 'verified' } },
      );
    return new Response(init.method === 'POST' ? null : JSON.stringify(body), {
      status: init.method === 'POST' ? 204 : 200,
      headers: { 'x-session-context': 'verified' },
    });
  });
  return paths;
}

function show(
  source: 'all' | 'store' = 'all',
  canEditAutomations = false,
  view: 'top' | 'loyalty' = 'top',
  productPromotion: { canViewProducts?: boolean; canEditSocial?: boolean } = {},
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const context: SessionContext = {
    user: { id: 'actor', name: 'Actor' },
    currentStore: {
      storeId: 'shop',
      name: 'Shop',
      canViewTeam: false,
      canEditTeam: false,
      canViewProducts: false,
      canEditProducts: false,
      canViewOrders: false,
      canEditOrders: false,
      canExportOrders: false,
      canPrintShippingLabels: false,
      canViewBilling: false,
      canViewDueBook: false,
      canEditDueBook: false,
      canViewCampaigns: false,
      canViewAnalytics: false,
      canChangeAttributionWindow: false,
      canEditCampaigns: false,
      canViewSocial: false,
      canEditSocial: false,
      canViewAutomations: false,
      canEditAutomations,
      canViewCustomers: true,
      canCreateCustomer: true,
      canExportCustomers: true,
      canViewChats: true,
      canEditChats: true,
      canViewSegments: true,
      canEditSegments: true,
      canApproveSupport: false,
      canTransferOwnership: false,
      canCloseStore: false,
      canViewStoreSettings: false,
      canEditStoreSettings: false,
      canChangeExtensions: false,
      ...productPromotion,
    },
    contextTag: 'verified',
    hasMemberships: true,
  };
  client.setQueryData(sessionContextKey, context);
  return render(
    <QueryClientProvider client={client}>
      <CustomerInsightsScreen source={source} view={view} />
    </QueryClientProvider>,
  );
}

describe('CustomerInsightsScreen', () => {
  it.each([
    { canEditSocial: true, canViewProducts: true, showAction: true },
    { canEditSocial: false, canViewProducts: true, showAction: false },
    { canEditSocial: true, canViewProducts: false, showAction: false },
  ])('offers a product post only with both permissions ($showAction)', async (permissions) => {
    serve({
      ...ready,
      insights: [
        {
          id: '3a1c9b52-4c7e-4b8e-9a51-0e6f3f0b2c15',
          kind: 'first_product_regulars',
          figures: {
            kind: 'first_product_regulars',
            categories: [
              { categoryName: 'Sarees', customers: 20, boughtAgain: 12, percentBoughtAgain: 60 },
            ],
          },
          factText: null,
          tipText: null,
          builtAt: '2026-11-29T01:00:00Z',
        },
      ],
    });
    const { showAction, ...access } = permissions;
    show('all', false, 'top', access);
    await screen.findByRole('heading', { name: 'First product that creates regulars' });
    const link = screen.queryByRole('link', { name: 'Draft a product post' });
    expect(link?.getAttribute('href')).toBe(
      showAction ? '/social/posts/new?source=first-product-insight' : undefined,
    );
  });

  it.each([true, false])(
    'shows the first-order workflow action for workflow editors (%s)',
    async (canEdit) => {
      serve(ready);
      show('all', canEdit);
      await screen.findByRole('heading', { name: 'Loyalty steps' });
      const link = screen.queryByRole('link', { name: 'Set up first-order follow-up' });
      expect(link?.getAttribute('href')).toBe(
        canEdit ? '/automations/new?template=first_order_follow_up' : undefined,
      );
    },
  );

  it('tells a small shop how many orders it needs', async () => {
    serve({ ...ready, ready: false, ordersInPeriod: 12, insights: [] });
    show();
    expect(await screen.findByText('Insights appear after 100 orders')).toBeTruthy();
    expect(screen.getByText('12 orders in the last 90 days so far.')).toBeTruthy();
  });

  it('shows the source KPIs and the exact numbers next to each chart bar', async () => {
    serve(ready);
    show();
    expect(await screen.findByText('40.00%', { exact: true })).toBeTruthy();
    expect(screen.getByText('21 days', { exact: true })).toBeTruthy();
    expect(screen.getByText('৳850', { exact: true })).toBeTruthy();
    expect(screen.getByText('Reached 2nd order')).toBeTruthy();
  });

  it('shows the fact and tip and hides a card marked not useful', async () => {
    const paths = serve(ready);
    show();
    expect(await screen.findByText('40 of 100 buyers ordered a second time.')).toBeTruthy();
    expect(screen.getByText('Message first-time buyers a week after delivery.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Not useful' }));
    expect(paths).toContain('POST /customer-insights/7d0f8a52-4c7e-4b8e-9a51-0e6f3f0b2c11/hide');
    await waitFor(() =>
      expect(screen.queryByText('40 of 100 buyers ordered a second time.')).toBeNull(),
    );
  });

  it('writes the period as a date range', async () => {
    serve(ready);
    show();
    expect(
      await screen.findByText('240 orders, 31 Aug to 28 Nov 2026. Rebuilt every night.'),
    ).toBeTruthy();
  });

  it('keeps the card and shows the error when Not useful fails', async () => {
    serve(ready, true);
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Not useful' }));
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Could not complete the request. Try again.',
    );
    expect(screen.getByText('40 of 100 buyers ordered a second time.')).toBeTruthy();
  });

  it('puts the chosen source in the address', async () => {
    serve(ready);
    show();
    await userEvent.click(await screen.findByRole('tab', { name: 'Store' }));
    expect(urlPush).toHaveBeenCalledWith('?source=store', { scroll: false });
  });
  it('shows only the selected insight group and preserves it when changing the source', async () => {
    serve({
      ...ready,
      insights: [
        ...ready.insights,
        {
          ...ready.insights[0]!,
          id: 'f01e5730-be93-49a8-8dfe-31dce278f003',
          kind: 'places',
          figures: {
            kind: 'places',
            districts: [{ district: 'Dhaka', orders: 30, customers: 20, percentRepeat: 20 }],
          },
        },
      ],
    });
    show('store', false, 'loyalty');
    expect(await screen.findByRole('heading', { name: 'Loyalty steps' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Places' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Loyalty' }).getAttribute('aria-selected')).toBe('true');
    await userEvent.click(screen.getByRole('tab', { name: 'Facebook' }));
    expect(urlPush).toHaveBeenLastCalledWith('?source=facebook&view=loyalty', { scroll: false });
  });
  it('explains the selected insight without requesting new data', async () => {
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    const paths = serve(ready);
    show('store');
    const button = await screen.findByRole('button', { name: 'See details for Loyalty steps' });
    const before = [...paths];
    await userEvent.click(button);
    const details = screen.getByRole('dialog', { name: 'How Dakly knows' });
    expect(within(details).getByText('Loyalty steps', { exact: true })).toBeTruthy();
    expect(within(details).getByText(/bought during the selected period/)).toBeTruthy();
    expect(within(details).getByText('Store', { exact: true })).toBeTruthy();
    expect(paths).toEqual(before);
    await userEvent.click(within(details).getByRole('button', { name: 'Close dialog' }));
    expect(screen.queryByRole('dialog', { name: 'How Dakly knows' })).toBeNull();
  });
});
