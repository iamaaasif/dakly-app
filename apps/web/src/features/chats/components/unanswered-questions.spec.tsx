// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { SessionContext } from '@dakly/contracts/sessions';
import { ToastProvider } from '@dakly/ui/toast';

import { UnansweredQuestions } from './unanswered-questions';
import { sessionContextKey } from '@/lib/session-context';

const headers = { 'x-session-context': 'verified' };
const calls: { path: string; method?: string; body?: string }[] = [];
const questionId = '0198c9d6-0000-7000-8000-000000000001';

function stubApi() {
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    calls.push({ path, method: init?.method, body: init?.body as string | undefined });
    if (path.endsWith('/knowledge-items/keywords'))
      return Response.json({ keywords: ['return', 'রিটার্ন'] }, { headers });
    if (init?.method === 'POST' && path.endsWith('/dismiss'))
      return new Response(null, { status: 204, headers });
    if (init?.method === 'POST') return Response.json({ id: 'item' }, { headers });
    return Response.json(
      {
        items: [
          {
            id: questionId,
            question: 'return nen ki?',
            timesAsked: 3,
            cause: 'no_match',
            firstAskedAt: '2026-11-29T06:00:00.000Z',
            lastAskedAt: '2026-11-30T06:00:00.000Z',
          },
        ],
      },
      { headers },
    );
  });
}

function show(canEdit = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop' },
    contextTag: 'verified',
    hasMemberships: true,
  } as SessionContext);
  return render(<UnansweredQuestions canEdit={canEdit} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    ),
  });
}

beforeAll(() => {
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
  calls.length = 0;
});

describe('Unanswered questions', () => {
  it('lists the question with how often customers asked it', async () => {
    stubApi();
    show();
    expect(await screen.findByText('return nen ki?')).toBeTruthy();
    expect(screen.getByText('Asked 3 times')).toBeTruthy();
  });

  it('shows no buttons to a member who cannot edit', async () => {
    stubApi();
    show(false);
    await screen.findByText('return nen ki?');
    expect(screen.queryByRole('button', { name: 'Write answer' })).toBeNull();
  });

  it('sends the written answer with suggested words for that question', async () => {
    stubApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Write answer' }));
    fireEvent.change(screen.getByLabelText('How should Dakly answer?'), {
      target: { value: '৭ দিনের মধ্যে রিটার্ন নিই।' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save and teach Dakly' }));
    await waitFor(() =>
      expect(
        calls.some((call) => call.path.endsWith(`/ai-unanswered-questions/${questionId}/answer`)),
      ).toBe(true),
    );
    const sent = calls.find((call) => call.path.endsWith('/answer'));
    expect(JSON.parse(sent?.body ?? '{}')).toEqual({
      answer: '৭ দিনের মধ্যে রিটার্ন নিই।',
      keywords: ['return', 'রিটার্ন'],
    });
  });

  it('dismisses a question', async () => {
    stubApi();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss' }));
    await waitFor(() =>
      expect(calls.some((call) => call.path.endsWith(`/${questionId}/dismiss`))).toBe(true),
    );
  });
});
