// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import type { SessionContext } from '@dakly/contracts/sessions';

import { CampaignApproved } from './campaign-approved';
import { sessionContextKey } from '@/lib/session-context';

const campaignId = '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e71';
const base: CampaignResponse = {
  id: campaignId,
  name: 'Winter sale',
  goal: null,
  channel: 'sms',
  content: { text: 'Winter sale today' },
  channelConnectionId: null,
  whatsappTemplateId: null,
  audienceAll: false,
  skipRecentBuyerDays: null,
  includeSegmentIds: [],
  excludeSegmentIds: [],
  scheduledFor: '2026-11-22T13:30:00Z',
  source: null,
  status: 'scheduled',
  pauseReason: null,
  approval: null,
  approvalFailureCode: null,
  startedAt: null,
  finishedAt: null,
  counts: {
    recipients: 33,
    skipped: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    tapped: 0,
    failed: 0,
    countedAt: null,
  },
  createdAt: '2026-11-01T04:00:00Z',
  updatedAt: '2026-11-01T04:00:00Z',
};

function show(campaign: Partial<CampaignResponse>) {
  vi.stubGlobal('fetch', () =>
    Promise.resolve(
      Response.json({ ...base, ...campaign }, { headers: { 'x-session-context': 'verified' } }),
    ),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop', canViewCampaigns: true },
    contextTag: 'verified',
    hasMemberships: true,
  } as unknown as SessionContext);
  render(
    <QueryClientProvider client={client}>
      <CampaignApproved campaignId={campaignId} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-21T04:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Campaign approved screen', () => {
  it('confirms a scheduled campaign with the people and the time', async () => {
    show({});
    expect(await screen.findByRole('heading', { name: 'Your campaign is scheduled' })).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('33 customers will get it on SMS');
    expect(screen.getByRole('status').textContent).toContain('22 Nov 2026');
    expect(screen.getByRole('link', { name: 'View campaigns' }).getAttribute('href')).toBe(
      '/campaigns',
    );
    expect(screen.getByRole('link', { name: 'Back to dashboard' }).getAttribute('href')).toBe(
      '/dashboard',
    );
  });

  it('says a send-now campaign is on its way', async () => {
    show({ scheduledFor: '2026-11-21T03:59:00Z' });
    expect(
      await screen.findByRole('heading', { name: 'Your campaign is on its way' }),
    ).toBeTruthy();
  });

  it('shows the audience check while the campaign is approving', async () => {
    show({ status: 'approving', approval: { checked: 40, estimatedTotal: 1000 } });
    expect(await screen.findByText(/Checked 40 of about 1,000 people/)).toBeTruthy();
  });

  it('explains why a failed approval came back as a draft', async () => {
    show({ status: 'draft', approvalFailureCode: 'WALLET_BALANCE_TOO_LOW' });
    expect((await screen.findByRole('alert')).textContent).toContain('balance was too low');
    expect(screen.getByRole('link', { name: 'Open the campaign' })).toBeTruthy();
  });
});
