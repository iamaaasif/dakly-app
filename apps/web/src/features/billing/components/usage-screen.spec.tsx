// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AiUsage } from '@dakly/contracts/billing';
import type { SessionContext } from '@dakly/contracts/sessions';

import { UsageScreen } from './usage-screen';
import { sessionContextKey } from '@/lib/session-context';

const usage: AiUsage = {
  periodStart: '2026-11-01T00:00:00Z',
  periodEnd: '2026-12-01T00:00:00Z',
  credits: [
    { key: 'ai_conversation', used: 90, allowance: 100 },
    { key: 'ai_content', used: 4, allowance: 50 },
    { key: 'ai_ask', used: 0, allowance: 20 },
    { key: 'ai_scan', used: 0, allowance: 0 },
  ],
  breakdown: [
    { type: 'chat_reply', used: 70 },
    { type: 'photo', used: 15 },
    { type: 'voice', used: 5 },
    { type: 'ad_photo', used: 0 },
    { type: 'content', used: 4 },
    { type: 'answer_polish', used: 2 },
    { type: 'other', used: 0 },
  ],
  aiCredits: {
    total: 0,
    fromPlan: 0,
    purchased: 0,
    planAllowance: 0,
    planResetsAt: '2026-12-01T00:00:00Z',
  },
};

function show(data: AiUsage) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string) => {
      const responses = {
        '/wallets': { smsCredits: 3240, whatsappPoisha: 100000 },
        '/overview': {
          status: 'active',
          usage: [
            { key: 'customers', used: 2486, allowance: 10000 },
            { key: 'seats', used: 4, allowance: 5 },
            { key: 'automations', used: 4, allowance: 0, isUnlimited: true },
          ],
        },
      };
      const payload =
        Object.entries(responses).find(([suffix]) => path.endsWith(suffix))?.[1] ?? data;
      return Response.json(payload, { headers: { 'x-session-context': 'verified' } });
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
      <UsageScreen />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AI usage', () => {
  it('shows credits left and what they went on, with chat activities grouped together', async () => {
    show(usage);
    expect(await screen.findByText('90 of 100')).toBeTruthy();
    const chatCredits = screen.getByText('AI chat credits').closest('li')!;
    expect(within(chatCredits).getByText('Almost at your limit.')).toBeTruthy();
    const chat = screen.getByText('Chat replies').closest('li')!;
    expect(within(chat).getByText('90')).toBeTruthy();
    expect(screen.getByText('4 · Unlimited')).toBeTruthy();
    expect(screen.getByText(/Resets Dec 1, 2026/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add AI credits' })).toHaveProperty(
      'hash',
      '#add-ai-credits',
    );
    expect(await screen.findByText('2,486 of 10,000')).toBeTruthy();
    expect(screen.getByText('4 of 5')).toBeTruthy();
    expect(screen.getByText('Saved customers and leads')).toBeTruthy();
    expect(screen.getByText('People who can sign in')).toBeTruthy();
    expect(screen.getByText('3,240 SMS')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Overview' }).getAttribute('href')).toBe('/billing');
  });

  it('says so when nothing was used', async () => {
    show({ ...usage, breakdown: usage.breakdown.map(({ type }) => ({ type, used: 0 })) });
    expect(await screen.findByText('No credits used yet this period.')).toBeTruthy();
  });
});
