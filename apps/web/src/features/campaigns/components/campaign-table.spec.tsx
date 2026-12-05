// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import type { SessionContext } from '@dakly/contracts/sessions';
import { ToastProvider } from '@dakly/ui/toast';

import { CampaignTable } from './campaign-table';
import { sessionContextKey } from '@/lib/session-context';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/campaigns',
  useSearchParams: () => new URLSearchParams(),
}));

function campaign(id: string, name: string): CampaignResponse {
  return {
    id,
    name,
    channel: 'sms',
    status: 'draft',
    includeSegmentIds: [],
    counts: null,
    attribution: undefined,
    updatedByName: null,
    createdAt: '2026-11-27T04:00:00Z',
    updatedAt: '2026-11-28T17:00:00Z',
  } as unknown as CampaignResponse;
}

const first = campaign('0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e71', 'Winter sale reminder');
const second = campaign('0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e72', 'Kurti draft');

function renderTable(campaigns: CampaignResponse[]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop', canEditCampaigns: true },
    contextTag: 'verified',
    hasMemberships: true,
  } as unknown as SessionContext);
  const ui = (items: CampaignResponse[]) => (
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CampaignTable campaigns={items} columns={['status']} canEdit />
      </ToastProvider>
    </QueryClientProvider>
  );
  const view = render(ui(campaigns));
  return (items: CampaignResponse[]) => view.rerender(ui(items));
}

afterEach(cleanup);

describe('Campaign cards', () => {
  it('shows attributed orders including zero for sent campaigns and leaves drafts unavailable', () => {
    const sent = {
      ...first,
      status: 'sent',
      counts: {
        recipients: 2_000,
        skipped: 0,
        sent: 2_000,
        delivered: 2_000,
        read: 0,
        tapped: 1_500,
        failed: 0,
        countedAt: null,
      },
    } satisfies CampaignResponse;
    renderTable([
      { ...sent, attribution: { orders: '1234', revenuePoisha: '90000' } },
      { ...sent, id: 'zero-orders', attribution: { orders: '0', revenuePoisha: '0' } },
      { ...second, attribution: { orders: '0', revenuePoisha: '0' } },
    ]);

    const cards = within(screen.getByRole('list', { name: 'Campaigns' })).getAllByRole('listitem');
    const values = cards.map(
      (card) => within(card).getByText('Orders').nextElementSibling?.textContent,
    );
    expect(values.slice(0, 2)).toEqual(['1,234', '0']);
    expect(values[2]).toContain('Unavailable');
  });
});

describe('Campaign table selection', () => {
  it('selects every row from the header box', () => {
    renderTable([first, second]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all campaigns on this page' }));
    expect(
      screen.getByRole('checkbox', { name: 'Select Kurti draft' }).getAttribute('data-state'),
    ).toBe('checked');
  });

  it('forgets rows that are no longer on the page', () => {
    const showRows = renderTable([first, second]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Winter sale reminder' }));
    showRows([second]);
    expect(
      screen
        .getByRole('checkbox', { name: 'Select all campaigns on this page' })
        .getAttribute('data-state'),
    ).toBe('unchecked');
  });

  it('leaves the header box unchecked when there are no rows', () => {
    renderTable([]);
    expect(
      screen
        .getByRole('checkbox', { name: 'Select all campaigns on this page' })
        .getAttribute('data-state'),
    ).toBe('unchecked');
  });
});
