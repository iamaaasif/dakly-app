// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type {
  CampaignListResponse,
  CampaignResponse,
  CampaignStatusCountsResponse,
} from '@dakly/contracts/campaigns';
import type { SessionContext } from '@dakly/contracts/sessions';
import { ToastProvider } from '@dakly/ui/toast';

import { parseCampaignsAddress } from '../campaigns-query';
import { CampaignsScreen } from './campaigns-screen';
import { sessionContextKey } from '@/lib/session-context';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: () => '/campaigns',
  useSearchParams: () => new URLSearchParams(),
}));

const sent: CampaignResponse = {
  id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e71',
  name: 'Winter sale reminder',
  goal: null,
  channel: 'messenger',
  content: { text: 'Winter sale is on.' },
  channelConnectionId: null,
  whatsappTemplateId: null,
  includeSegmentIds: ['a', 'b'],
  excludeSegmentIds: [],
  audienceAll: false,
  skipRecentBuyerDays: null,
  source: null,
  scheduledFor: null,
  status: 'sent',
  pauseReason: null,
  approval: null,
  approvalFailureCode: null,
  startedAt: '2026-11-28T16:19:00Z',
  finishedAt: '2026-11-28T17:00:00Z',
  counts: {
    recipients: 200,
    skipped: 0,
    sent: 200,
    delivered: 190,
    read: 100,
    tapped: 50,
    failed: 0,
    countedAt: null,
  },
  attribution: { orders: '4', revenuePoisha: '800000' },
  updatedByName: 'Rina Akter',
  createdAt: '2026-11-27T04:00:00Z',
  updatedAt: '2026-11-28T17:00:00Z',
};
const draft: CampaignResponse = {
  ...sent,
  id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e72',
  name: 'Kurti draft',
  channel: 'sms',
  status: 'draft',
  startedAt: null,
  finishedAt: null,
  includeSegmentIds: [],
  attribution: undefined,
  updatedByName: null,
};

const counts: CampaignStatusCountsResponse = {
  all: 2,
  draft: 1,
  waiting_approval: 0,
  approving: 0,
  scheduled: 0,
  sending: 0,
  paused: 0,
  sent: 1,
  cancelled: 0,
  failed: 0,
};

function show(items: CampaignListResponse['items'], address: Record<string, string> = {}) {
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const body = String(input).includes('status-counts') ? counts : { items, nextCursor: null };
    return Response.json(body, { headers: { 'x-session-context': 'verified' } });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop', canViewCampaigns: true, canEditCampaigns: true },
    contextTag: 'verified',
    hasMemberships: true,
  } as unknown as SessionContext);
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <CampaignsScreen {...parseCampaignsAddress(address)!} />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Campaigns list', () => {
  it('shows a tab for each status with its count', async () => {
    show([sent, draft]);
    expect(await screen.findByRole('tab', { name: /^All\s*2$/ })).toBeTruthy();
    expect(await screen.findByRole('tab', { name: /^Drafts\s*1$/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /^Paused\s*0$/ })).toBeTruthy();
  });

  it('shows rates, revenue and who last changed a sent campaign, and dashes for a draft', async () => {
    show([sent, draft]);
    const rows = await screen.findAllByRole('row');
    const sentRow = within(rows.find((row) => within(row).queryByText('Winter sale reminder'))!);
    expect(sentRow.getByText('25.00%')).toBeTruthy();
    expect(sentRow.getByText('50.00%')).toBeTruthy();
    expect(sentRow.getByText('৳8,000')).toBeTruthy();
    expect(sentRow.getByText('Rina Akter')).toBeTruthy();
    expect(sentRow.getByText('2 segments', { exact: false })).toBeTruthy();
    const draftRow = within(rows.find((row) => within(row).queryByText('Kurti draft'))!);
    expect(draftRow.getAllByText('Unavailable').length).toBeGreaterThanOrEqual(4);
  });

  it('leaves out the columns the address turns off', async () => {
    show([sent], { columns: 'status,date' });
    await screen.findByRole('row', { name: /Winter sale reminder/ });
    expect(screen.queryByRole('columnheader', { name: 'Revenue' })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Date' })).toBeTruthy();
  });

  it('gives a shop with no campaigns a way to make the first', async () => {
    show([]);
    expect(await screen.findByText('No campaign created yet')).toBeTruthy();
    expect(screen.getByText(/Promote a new collection/)).toBeTruthy();
    expect(screen.getByText(/agreed to hear from you/)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /Create campaign/ })).toHaveLength(2);
  });

  it('shows a status without a tab in the Status select and leaves every tab unselected', async () => {
    show([sent], { status: 'sending' });
    await screen.findByRole('row', { name: /Winter sale reminder/ });
    expect(screen.getByRole('combobox', { name: 'Status' }).textContent).toContain('Sending');
    for (const tab of screen.getAllByRole('tab'))
      expect(tab.getAttribute('aria-selected')).toBe('false');
  });

  it('drops a creation date range from an old link', () => {
    const state = parseCampaignsAddress({ createdFrom: '2026-01-01', search: 'eid' });
    expect(state?.query).toMatchObject({ search: 'eid' });
    expect(state?.query.createdFrom).toBeUndefined();
  });

  it('says so when a filter matches nothing', async () => {
    show([], { search: 'zzz' });
    expect(await screen.findByText('No campaigns match')).toBeTruthy();
    expect(screen.queryByText(/Promote a new collection/)).toBeNull();
  });
});
