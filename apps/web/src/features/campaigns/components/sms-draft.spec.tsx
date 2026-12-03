// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CampaignEstimateResponse, CampaignResponse } from '@dakly/contracts/campaigns';
import type { SessionContext } from '@dakly/contracts/sessions';

import { CampaignBuilder } from './campaign-builder';
import { sessionContextKey } from '@/lib/session-context';

// Keep coverage for the SMS flow retained for a later release.
vi.mock('@/lib/messaging-channels', () => ({ smsAvailable: true }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => '/campaigns/draft',
  useSearchParams: () => new URLSearchParams({ step: 'audience' }),
}));

const draft: CampaignResponse = {
  id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e71',
  name: 'Winter sale',
  goal: null,
  channel: 'sms',
  content: { text: 'Winter sale today' },
  channelConnectionId: null,
  whatsappTemplateId: null,
  includeSegmentIds: [],
  excludeSegmentIds: [],
  audienceAll: false,
  skipRecentBuyerDays: null,
  scheduledFor: null,
  source: null,
  status: 'draft',
  pauseReason: null,
  approval: null,
  approvalFailureCode: null,
  startedAt: null,
  finishedAt: null,
  counts: {
    recipients: 0,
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
const estimate: CampaignEstimateResponse = {
  isComplete: true,
  audienceCount: 1840,
  skippedByReason: { no_consent: 6, no_address: 2 },
  recipientsCount: 1832,
  smsParts: 1,
  smsCredits: 1832,
  costPoisha: 0,
};
const segments = [
  {
    id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e81',
    name: 'Dhaka buyers',
    contactCount: 420,
    rules: {
      match: 'all',
      conditions: [{ field: 'total_spent', operator: 'at_least', amountPoisha: 500000 }],
    },
  },
  {
    id: '0193a3c0-7b1e-7c3a-9f00-5a1b2c3d4e82',
    name: 'Stopped buying',
    contactCount: 128,
    rules: {
      match: 'all',
      conditions: [{ field: 'order_count', operator: 'at_most', count: 1 }],
    },
  },
];

const session = {
  user: { id: 'member', name: 'Member' },
  currentStore: { storeId: 'shop', name: 'Shop', canEditCampaigns: true },
  contextTag: 'verified',
  hasMemberships: true,
} as unknown as SessionContext;

function show() {
  const patches: unknown[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const headers = { 'x-session-context': 'verified' };
    if (url.endsWith('/me/context')) return Response.json(session, { headers });
    if (init?.method === 'PATCH') {
      const change = JSON.parse(String(init.body)) as Partial<CampaignResponse>;
      patches.push(change);
      return Response.json({ ...draft, ...change }, { headers });
    }
    if (url.includes('/channel-reach'))
      return Response.json({ sms: 2077, whatsapp: 0, messenger: 0, instagram: 0 }, { headers });
    if (url.includes('/estimate')) return Response.json(estimate, { headers });
    return Response.json({ items: segments, nextCursor: null }, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, session);
  render(
    <QueryClientProvider client={client}>
      <CampaignBuilder campaign={draft} />
    </QueryClientProvider>,
  );
  return patches;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SMS audience step', () => {
  it('saves the chosen segments and shows who will receive the message', async () => {
    const patches = show();
    const user = userEvent.setup();
    const sendTo = await screen.findByRole('group', { name: 'Send to' });
    await user.click(within(sendTo).getByRole('checkbox', { name: /Dhaka buyers/ }));
    expect(within(sendTo).getByText('1 segment selected')).toBeTruthy();
    expect(within(sendTo).getByText('Spent ৳5,000 or more')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: /Leave out a segment/ }));
    const dhaka = await screen.findByRole('menuitemcheckbox', { name: 'Dhaka buyers' });
    expect(dhaka.getAttribute('aria-disabled')).toBe('true');
    await user.click(screen.getByRole('menuitemcheckbox', { name: 'Stopped buying' }));
    await user.keyboard('{Escape}');
    const card = await screen.findByRole('region', { name: 'Who gets this campaign' });
    await waitFor(() => expect(card.textContent).toContain('1,832'));
    expect(card.textContent).toContain('1,840');
    expect(card.textContent).toContain('No SMS consent');
    expect(card.textContent).toContain('Invalid or missing number');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({
      includeSegmentIds: [segments[0]!.id],
      excludeSegmentIds: [segments[1]!.id],
    });
  });

  it('sends to all customers and skips recent buyers', async () => {
    const patches = show();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('radio', { name: /All customers/ }));
    expect(screen.queryByRole('group', { name: 'Send to' })).toBeNull();
    await user.click(screen.getByRole('checkbox', { name: /Skip customers who ordered/ }));
    const card = await screen.findByRole('region', { name: 'Who gets this campaign' });
    expect(card.textContent).toContain('All customers');
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ audienceAll: true, skipRecentBuyerDays: 7 });
  });
});
