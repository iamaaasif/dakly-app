// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AnswerSuggestionsResponse } from '@dakly/contracts/ai-answer-suggestions';
import type { SessionContext } from '@dakly/contracts/sessions';
import { ToastProvider } from '@dakly/ui/toast';

import { SuggestedAnswersCard } from './suggested-answers-card';
import { sessionContextKey } from '@/lib/session-context';

const headers = { 'x-session-context': 'verified' };
const calls: { path: string; method?: string; body?: string }[] = [];
const id = crypto.randomUUID();

const suggestions: AnswerSuggestionsResponse = {
  items: [
    {
      id,
      question: 'Exchange kora jabe?',
      answer: 'জি, ব্যবহার না করলে সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়।',
      keywords: ['exchange', 'এক্সচেঞ্জ'],
      createdAt: '2026-11-30T01:00:00.000Z',
    },
  ],
};

function show(response: AnswerSuggestionsResponse, canReview = true) {
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    calls.push({ path, method: init?.method, body: init?.body as string | undefined });
    if (init?.method === 'POST') return new Response(null, { status: 204, headers });
    return Response.json(response, { headers });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop' },
    contextTag: 'verified',
    hasMemberships: true,
  } as SessionContext);
  render(<SuggestedAnswersCard canReview={canReview} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    ),
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  calls.length = 0;
});

describe('Suggested answers card', () => {
  it('shows a suggestion and approves it as drafted', async () => {
    show(suggestions);
    expect(await screen.findByText('Exchange kora jabe?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')).toMatchObject({
        path: `/api/ai-agent/suggested-answers/${id}/approve`,
        body: JSON.stringify({
          question: 'Exchange kora jabe?',
          answer: 'জি, ব্যবহার না করলে সাত দিনের মধ্যে এক্সচেঞ্জ করা যায়।',
          keywords: ['exchange', 'এক্সচেঞ্জ'],
        }),
      }),
    );
  });

  it('dismisses a suggestion', async () => {
    show(suggestions);
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(
        calls.some((call) => call.path === `/api/ai-agent/suggested-answers/${id}/dismiss`),
      ).toBe(true),
    );
  });

  it('says so when nothing is suggested', async () => {
    show({ items: [] });
    expect(await screen.findByText('No suggestions yet.')).toBeTruthy();
  });

  it('hides the buttons from people who cannot edit the AI agent', async () => {
    show(suggestions, false);
    await screen.findByText('Exchange kora jabe?');
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});
