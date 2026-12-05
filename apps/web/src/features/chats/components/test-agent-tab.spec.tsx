// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { TestAnswerResponse } from '@dakly/contracts/ai-practice';
import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';
import type { SessionContext } from '@dakly/contracts/sessions';
import { ToastProvider } from '@dakly/ui/toast';

import { TestAgentTab } from './test-agent-tab';
import { sessionContextKey } from '@/lib/session-context';

const headers = { 'x-session-context': 'verified' };
const bodies: string[] = [];

const knowledgeCalls: { path: string; method?: string; body?: string }[] = [];

function stubAnswer(answer: TestAnswerResponse, items: Partial<KnowledgeItemResponse>[] = []) {
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path.includes('/knowledge-items')) {
      knowledgeCalls.push({ path, method: init?.method, body: init?.body as string | undefined });
      if (path.endsWith('/keywords'))
        return Response.json({ keywords: ['showroom', 'dokan'] }, { headers });
      const isRead = !init?.method || init.method === 'GET';
      return Response.json(isRead ? { items, nextCursor: null } : {}, { headers });
    }
    bodies.push(init?.body as string);
    return Response.json(answer, { headers });
  });
}

// jsdom has no modal dialogs, which the answer form opens in.
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.open = false;
  };
});

function show(canEdit = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop' },
    contextTag: 'verified',
    hasMemberships: true,
  } as SessionContext);
  return render(<TestAgentTab canEdit={canEdit} />, {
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
  bodies.length = 0;
  knowledgeCalls.length = 0;
});

describe('Test the agent tab', () => {
  it('sends the typed message and shows the reply', async () => {
    stubAnswer({
      kind: 'reply',
      text: 'House 12, Road 5, Dhanmondi.',
      source: { kind: 'answer', itemId: 'answer-1', question: 'Showroom kothay?' },
    });
    show();
    fireEvent.change(screen.getByLabelText('Customer message'), {
      target: { value: 'Showroom kothay?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('House 12, Road 5, Dhanmondi.')).toBeTruthy();
    expect(screen.getByText('Answered from your answer: “Showroom kothay?”')).toBeTruthy();
    expect(JSON.parse(bodies[0]!)).toEqual({ question: 'Showroom kothay?' });
  });

  it('runs an example question with one click', async () => {
    stubAnswer({ kind: 'reply', text: 'Yes, M is in stock.', source: { kind: 'products' } });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Kurti te pocket ache?' }));
    await waitFor(() => expect(bodies.length).toBe(1));
    expect(JSON.parse(bodies[0]!)).toEqual({ question: 'Kurti te pocket ache?' });
    expect(await screen.findByText('Yes, M is in stock.')).toBeTruthy();
    expect(screen.getByText('Answered from Products and stock')).toBeTruthy();
  });

  it('says when the agent would hand over and why', async () => {
    stubAnswer({ kind: 'handover', reason: 'refund' });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Is the fabric real cotton?' }));
    expect(
      await screen.findByText(
        '(Dakly stops and calls your team: This is about a refund or exchange.)',
      ),
    ).toBeTruthy();
    expect(screen.getByText('Hand-off rule')).toBeTruthy();
  });

  it('says what Dakly does not know yet when nothing in Knowledge answers', async () => {
    stubAnswer({ kind: 'handover', reason: 'out_of_scope' });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Is the fabric real cotton?' }));
    expect(
      await screen.findByText('Dakly doesn’t know this yet, so it calls your team.'),
    ).toBeTruthy();
  });

  it('names the file a reply came from', async () => {
    stubAnswer({
      kind: 'reply',
      text: 'M is chest 38.',
      source: { kind: 'file', fileName: 'Size chart.pdf' },
    });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Kurti te pocket ache?' }));
    expect(await screen.findByText('Answered from Size chart.pdf')).toBeTruthy();
  });

  it('names the website link a reply came from', async () => {
    stubAnswer({
      kind: 'reply',
      text: 'Exchange within 3 days.',
      source: { kind: 'website', url: 'https://urbantrend.com.bd/policy' },
    });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Kurti te pocket ache?' }));
    expect(
      await screen.findByText('Answered from your website link: https://urbantrend.com.bd/policy'),
    ).toBeTruthy();
  });

  it('changes the answer Dakly used from the test', async () => {
    stubAnswer(
      {
        kind: 'reply',
        text: 'Showroom is closed.',
        source: { kind: 'answer', itemId: 'answer-1', question: 'Showroom kothay?' },
      },
      [
        {
          id: 'answer-1',
          kind: 'policy',
          question: 'Showroom kothay?',
          answer: 'Showroom is closed.',
          keywords: ['showroom'],
        },
      ],
    );
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Where is your showroom?' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Not right? Change the answer' }));
    fireEvent.change(await screen.findByLabelText('Dakly replies'), {
      target: { value: 'House 12, Road 5, Dhanmondi.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    await waitFor(() => expect(knowledgeCalls.some((call) => call.method === 'PATCH')).toBe(true));
    const patch = knowledgeCalls.find((call) => call.method === 'PATCH')!;
    expect(patch.path).toContain('/knowledge-items/answer-1');
    expect(JSON.parse(patch.body!)).toMatchObject({ answer: 'House 12, Road 5, Dhanmondi.' });
  });

  it('teaches a new answer when Knowledge had none, with words picked from the question', async () => {
    stubAnswer({ kind: 'handover', reason: 'out_of_scope' });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Where is your showroom?' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Teach Dakly the answer' }));
    expect(
      (await screen.findByLabelText('When a customer asks')) as HTMLInputElement,
    ).toHaveProperty('value', 'Where is your showroom?');
    fireEvent.change(screen.getByLabelText('Dakly replies'), {
      target: { value: 'House 12, Road 5, Dhanmondi.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save answer' }));
    await waitFor(() =>
      expect(
        knowledgeCalls.some(
          (call) =>
            call.method === 'POST' &&
            !call.path.endsWith('/keywords') &&
            call.path.endsWith('/knowledge-items'),
        ),
      ).toBe(true),
    );
    const created = knowledgeCalls.find(
      (call) => call.path.endsWith('/knowledge-items') && call.method === 'POST',
    )!;
    expect(JSON.parse(created.body!)).toMatchObject({
      kind: 'policy',
      question: 'Where is your showroom?',
      keywords: ['showroom', 'dokan'],
    });
  });

  it('offers Change the answer under a hand-off rule or a product reply, and Teach only when nothing answers', async () => {
    stubAnswer({ kind: 'handover', reason: 'refund' });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Is the fabric real cotton?' }));
    expect(
      await screen.findByRole('button', { name: 'Not right? Change the answer' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Teach Dakly the answer' })).toBeNull();
  });

  it('does not offer the test to someone who cannot edit settings', () => {
    show(false);
    expect(screen.queryByLabelText('Customer message')).toBeNull();
    expect(screen.getByText(/Only owners and admins/)).toBeTruthy();
  });
});
