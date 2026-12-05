// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { InvoiceDetail, InvoiceListResponse, PlanOverview } from '@dakly/contracts/billing';
import type { SessionContext } from '@dakly/contracts/sessions';

import { InvoiceDocument } from './invoice-document';
import { InvoicesScreen } from './invoices-screen';
import { sessionContextKey } from '@/lib/session-context';

const overview = {
  planName: 'Growth',
  billingCycle: 'monthly',
  nextBillPoisha: 401_350,
  periodEnd: '2026-12-01T00:00:00Z',
  renewalMethod: 'bkash_agreement',
} as PlanOverview;
const list: InvoiceListResponse = {
  invoices: [
    {
      id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e5f',
      number: 'DK-2026-27-000123',
      kind: 'invoice',
      status: 'paid',
      issuedAt: '2026-11-01T04:00:00Z',
      paidAt: '2026-11-01T04:00:00Z',
      description: 'Growth plan, monthly',
      subtotalPoisha: 349_000,
      vatPoisha: 52_350,
      totalPoisha: 401_350,
      periodStart: null,
      periodEnd: null,
      paymentMethod: null,
      paymentReference: null,
      purchaseKind: null,
    },
  ],
  nextCursor: null,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Payments and invoices', () => {
  it('shows the next payment, Nagad and a download link per invoice', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (path: string) =>
        Response.json(path.includes('/invoices?') ? list : overview, {
          headers: { 'x-session-context': 'verified' },
        }),
      ),
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(sessionContextKey, {
      user: { id: 'member', name: 'Member' },
      currentStore: { storeId: 'shop', name: 'Shop', canViewBilling: true },
      contextTag: 'verified',
      hasMemberships: true,
    } as SessionContext);
    render(
      <QueryClientProvider client={client}>
        <InvoicesScreen billingInformation={null} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Next payment: ৳4,013.50 on Dec 1, 2026')).toBeTruthy();
    expect(screen.getByText('Nagad')).toBeTruthy();
    expect(screen.queryByText('bKash')).toBeNull();
    expect(screen.queryByText('City Bank cards')).toBeNull();
    expect(screen.queryByText('Bangla QR')).toBeNull();
    const cards = await screen.findByRole('list', { name: 'Invoices' });
    expect(within(cards).getByText('Amount')).toBeTruthy();
    expect(within(cards).getByText('৳4,013.50')).toBeTruthy();
    expect(within(cards).getByText('৳523.50')).toBeTruthy();
    for (const view of [cards, screen.getByRole('table')]) {
      const link = within(view).getByRole('link', { name: 'Download invoice DK-2026-27-000123' });
      expect(link.getAttribute('href')).toBe(
        '/billing/invoices/0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e5f/print#print',
      );
    }
  });
});

describe('InvoiceDocument', () => {
  it('prints the VAT split and who was billed', () => {
    const invoice: InvoiceDetail = {
      ...list.invoices[0]!,
      lines: [{ name: 'Growth plan, monthly', amountPoisha: 349_000 }],
      billTo: { name: 'Urban Trend', email: null, address: 'Dhaka', vatBin: '1234567890123' },
      vatRateBasisPoints: 1500,
    };
    render(<InvoiceDocument invoice={invoice} />);
    expect(screen.getByText('VAT (15%)')).toBeTruthy();
    expect(screen.getByText('৳523.50')).toBeTruthy();
    expect(screen.getByText('BIN 1234567890123')).toBeTruthy();
  });
});
