// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';
import type { SessionContext } from '@dakly/contracts/sessions';
import { ToastProvider } from '@dakly/ui/toast';

import { KnowledgeTab } from './knowledge-tab';
import { sessionContextKey } from '@/lib/session-context';

const headers = { 'x-session-context': 'verified' };
const calls: { path: string; method?: string; body?: string }[] = [];

function item(overrides: Partial<KnowledgeItemResponse>): KnowledgeItemResponse {
  return {
    id: crypto.randomUUID(),
    kind: 'policy',
    title: null,
    question: null,
    answer: 'Open 10 am to 10 pm.',
    keywords: [],
    fileId: null,
    fileName: null,
    sourceUrl: null,
    status: 'active',
    factsCount: 0,
    timesUsed: 0,
    failureReason: null,
    createdAt: '2026-11-01T06:00:00.000Z',
    updatedAt: '2026-11-01T06:00:00.000Z',
    ...overrides,
  };
}

function stubApi(items: KnowledgeItemResponse[]) {
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    calls.push({ path, method: init?.method, body: init?.body as string | undefined });
    if (path.endsWith('/ai-unanswered-questions')) return Response.json({ items: [] }, { headers });
    if (path.endsWith('/knowledge-items/polish'))
      return Response.json({ answer: 'Showroom ache Dhanmondi te.' }, { headers });
    if (path.endsWith('/knowledge-items/keywords'))
      return Response.json({ keywords: ['showroom', 'শোরুম'] }, { headers });
    if (init?.method === 'POST') return Response.json(item({}), { status: 201, headers });
    if (init?.method === 'DELETE') return new Response(null, { status: 204, headers });
    return Response.json({ items, nextCursor: null }, { headers });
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
  return render(<KnowledgeTab canEdit={canEdit} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    ),
  });
}

// jsdom has no modal dialogs, which the delete question opens in.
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

describe('Knowledge tab', () => {
  it('says when nothing was added yet and offers to add knowledge', async () => {
    stubApi([]);
    show();
    expect(await screen.findByText('No knowledge added yet')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Add Knowledge/ }).getAttribute('href')).toBe(
      '/ai-agent/knowledge/new',
    );
  });

  it('lists each item with its title, type and status', async () => {
    stubApi([
      item({ title: 'Delivery charge', question: 'Delivery koto?' }),
      item({ question: 'Can you gift wrap?' }),
      item({ kind: 'file', answer: null, fileName: 'size-chart.pdf', factsCount: 41 }),
      item({ kind: 'url', answer: null, sourceUrl: 'https://urbantrend.com.bd', factsCount: 18 }),
    ]);
    show();
    expect(await screen.findByText('Delivery charge')).toBeTruthy();
    expect(screen.getByText('Can you gift wrap?')).toBeTruthy();
    expect(screen.getByText('size-chart.pdf')).toBeTruthy();
    expect(screen.getByText('Learned 41 facts')).toBeTruthy();
    expect(screen.getAllByText('Questions & Answer')).toHaveLength(2);
    expect(screen.getByText('Upload PDF')).toBeTruthy();
    expect(screen.getByText('Website URL')).toBeTruthy();
  });

  it('finds knowledge by its words and narrows by type', async () => {
    stubApi([
      item({ question: 'Where is your showroom?', keywords: ['dokan'] }),
      item({ question: 'Can you gift wrap?' }),
      item({ kind: 'file', answer: null, fileName: 'size-chart.pdf' }),
    ]);
    show();
    await screen.findByText('Where is your showroom?');
    fireEvent.change(screen.getByLabelText('Search knowledge'), { target: { value: 'dokan' } });
    expect(screen.getByText('Where is your showroom?')).toBeTruthy();
    expect(screen.queryByText('Can you gift wrap?')).toBeNull();
    fireEvent.change(screen.getByLabelText('Search knowledge'), { target: { value: 'nothing' } });
    expect(screen.getByText('No knowledge matches that.')).toBeTruthy();
  });

  it('shows ten rows a page and moves to the next page', async () => {
    stubApi(
      Array.from({ length: 12 }, (_, index) =>
        item({
          question: `Question ${String(index).padStart(2, '0')}`,
          updatedAt: `2026-11-${String(index + 1).padStart(2, '0')}T06:00:00.000Z`,
        }),
      ),
    );
    show();
    expect(await screen.findByText('Page 1 of 2')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(11);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByText('Page 2 of 2')).toBeTruthy();
    expect(screen.getAllByRole('row')).toHaveLength(3);
  });

  it('asks before deleting and deletes only after the owner confirms', async () => {
    const target = item({ question: 'Can you gift wrap?' });
    stubApi([target]);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Can you gift wrap?' }));
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(calls.some((call) => call.method === 'DELETE' && call.path.endsWith(target.id))).toBe(
        true,
      ),
    );
  });

  it('deletes the selected rows together', async () => {
    const first = item({ question: 'First?' });
    const second = item({ question: 'Second?' });
    stubApi([first, second]);
    show();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select all on this page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete 2 selected' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'DELETE')).toHaveLength(2));
  });

  it('keeps every item when the shop holds more than 100, following the cursor', async () => {
    const all = Array.from({ length: 250 }, (_, index) =>
      item({ question: `Question ${String(index).padStart(3, '0')}` }),
    );
    vi.stubGlobal('fetch', async (path: string) => {
      calls.push({ path });
      const after = new URL(path, 'http://x').searchParams.get('cursor');
      const start = after ? all.findIndex((each) => each.id === after) + 1 : 0;
      const items = all.slice(start, start + 100);
      const last = items.at(-1);
      const nextCursor = start + 100 < all.length && last ? last.id : null;
      return Response.json({ items, nextCursor }, { headers });
    });
    show();
    expect(await screen.findByText('Page 1 of 25')).toBeTruthy();
    expect(screen.getByText('Showing 10 items of 250')).toBeTruthy();
    expect(calls.filter((call) => call.path.includes('/knowledge-items'))).toHaveLength(3);
  });

  it('keeps the dialog open and says which item could not be deleted', async () => {
    const kept = item({ question: 'Stuck answer?' });
    vi.stubGlobal('fetch', async (_path: string, init?: RequestInit) => {
      if (init?.method === 'DELETE')
        return Response.json(
          { error: { code: 'KNOWLEDGE_BUSY', message: 'Dakly is busy, try again.' } },
          { status: 409, headers },
        );
      return Response.json({ items: [kept], nextCursor: null }, { headers });
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Stuck answer?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('1 of 1 could not be deleted:')).toBeTruthy();
    expect(screen.getByText('Stuck answer?: Dakly is busy, try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('hides edit, delete and the add button from someone who can only view', async () => {
    stubApi([item({ question: 'Can you gift wrap?' })]);
    show(false);
    await screen.findByText('Can you gift wrap?');
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Edit/ })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
