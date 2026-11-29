// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';
import type { SessionContext } from '@dakly/contracts/sessions';
import { ToastProvider } from '@dakly/ui/toast';

import { KnowledgeEditor } from './knowledge-editor';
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
    if (path.endsWith('/knowledge-items/polish'))
      return Response.json({ answer: 'Showroom ache Dhanmondi te.' }, { headers });
    if (path.endsWith('/knowledge-items/keywords'))
      return Response.json({ keywords: ['showroom', 'শোরুম'] }, { headers });
    if (init?.method === 'POST') return Response.json(item({}), { status: 201, headers });
    if (init?.method === 'DELETE') return new Response(null, { status: 204, headers });
    const found = items.find((each) => path.endsWith(`/knowledge-items/${each.id}`));
    if (found) return Response.json(found, { headers });
    return Response.json({ items, nextCursor: null }, { headers });
  });
}

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

function show(id: string | null = null, canEdit = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    user: { id: 'member', name: 'Member' },
    currentStore: { storeId: 'shop', name: 'Shop', canEditStoreSettings: canEdit },
    contextTag: 'verified',
    hasMemberships: true,
  } as SessionContext);
  return render(<KnowledgeEditor id={id} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    ),
  });
}

// jsdom lacks what the type list needs to open.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => undefined;
  Element.prototype.releasePointerCapture = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
  // jsdom's File cannot read its own text yet.
  File.prototype.text = function (this: File) {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsText(this);
    });
  };
});

afterEach(() => {
  cleanup();
  push.mockClear();
  vi.unstubAllGlobals();
  calls.length = 0;
});

describe('Knowledge editor', () => {
  it('saves a question and answer with its title and goes back to Knowledge', async () => {
    stubApi([]);
    show();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Showroom' } });
    fireEvent.change(screen.getByLabelText('When a customer asks'), {
      target: { value: 'Showroom kothay?' },
    });
    fireEvent.change(screen.getByLabelText(/Add replies/), {
      target: { value: 'Dhanmondi 12.' },
    });
    fireEvent.change(screen.getByLabelText(/Also use it for these words/), {
      target: { value: 'showroom, dokan' },
    });
    fireEvent.submit(screen.getByRole('form', { name: 'Add knowledge' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/ai-agent'));
    const create = calls.find(
      (call) => call.path.endsWith('/knowledge-items') && call.method === 'POST',
    );
    expect(JSON.parse(create?.body ?? '{}')).toEqual({
      kind: 'policy',
      title: 'Showroom',
      question: 'Showroom kothay?',
      answer: 'Dhanmondi 12.',
      keywords: ['showroom', 'dokan'],
    });
  });

  it('asks for the question and the reply before saving', async () => {
    stubApi([]);
    show();
    fireEvent.submit(screen.getByRole('form', { name: 'Add knowledge' }));
    expect(await screen.findByText('Write what customers ask.')).toBeTruthy();
    expect(screen.getByText('Write how Dakly should answer.')).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('opens an answer by its id and sends the change to that item', async () => {
    const target = item({ title: 'Showroom', question: 'Showroom kothay?', answer: 'Old.' });
    stubApi([target]);
    show(target.id);
    const reply = await screen.findByLabelText(/Add replies/);
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Showroom');
    fireEvent.change(reply, { target: { value: 'New.' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Add knowledge' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/ai-agent'));
    const change = calls.find((call) => call.method === 'PATCH');
    expect(change?.path.endsWith(target.id)).toBe(true);
    expect(JSON.parse(change?.body ?? '{}').answer).toBe('New.');
  });

  it('does not open a file for editing as an answer', async () => {
    const file = item({ kind: 'file', answer: null, fileName: 'prices.pdf' });
    stubApi([file]);
    show(file.id);
    expect(await screen.findByText(/Only answers can be edited here/)).toBeTruthy();
  });

  it('adds a website link and sends it with the scheme', async () => {
    stubApi([]);
    show();
    fireEvent.click(screen.getByRole('combobox', { name: 'Knowledge Type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Website URL' }));
    fireEvent.change(screen.getByLabelText('Page link'), {
      target: { value: 'urbantrend.com.bd/delivery' },
    });
    fireEvent.submit(screen.getByRole('form', { name: 'Add knowledge' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith('/ai-agent'));
    const create = calls.find((call) => call.method === 'POST');
    expect(JSON.parse(create?.body ?? '{}')).toEqual({
      kind: 'url',
      url: 'https://urbantrend.com.bd/delivery',
    });
  });

  it('refuses a link that is not a web address', async () => {
    stubApi([]);
    show();
    fireEvent.click(screen.getByRole('combobox', { name: 'Knowledge Type' }));
    fireEvent.click(await screen.findByRole('option', { name: 'Website URL' }));
    fireEvent.change(screen.getByLabelText('Page link'), { target: { value: 'ftp://files' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Add knowledge' }));
    expect(await screen.findByText(/Paste a web link/)).toBeTruthy();
    expect(calls.some((call) => call.method === 'POST')).toBe(false);
  });

  it('lists the CSV rows that could not be added and keeps the good ones', async () => {
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      calls.push({ path, method: init?.method, body: init?.body as string | undefined });
      if (path.endsWith('/knowledge-items/csv'))
        return Response.json(
          { createdCount: 1, errors: [{ row: 3, column: 'answer', message: 'Write an answer.' }] },
          { headers },
        );
      return Response.json({ items: [], nextCursor: null }, { headers });
    });
    show();
    fireEvent.click(screen.getByRole('combobox', { name: 'Knowledge Type' }));
    fireEvent.click(await screen.findByRole('option', { name: /Upload CSV/ }));
    const file = new File(['question,answer\nA,B\nC,'], 'qa.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByLabelText('Choose a CSV file'), { target: { files: [file] } });
    fireEvent.submit(screen.getByRole('form', { name: 'Add knowledge' }));
    expect(await screen.findByText(/Row 3: Write the answer./)).toBeTruthy();
    expect(screen.getByText(/Added 1\./)).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('answers in the live test from the practice endpoint', async () => {
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      calls.push({ path, method: init?.method, body: init?.body as string | undefined });
      if (path.endsWith('/ai-agent/test'))
        return Response.json(
          { kind: 'reply', text: 'Dhanmondi 12.', source: { kind: 'general' } },
          { headers },
        );
      return Response.json({ items: [], nextCursor: null }, { headers });
    });
    show();
    fireEvent.change(screen.getByLabelText('Customer message'), {
      target: { value: 'Showroom kothay?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Dhanmondi 12.')).toBeTruthy();
  });

  it('keeps the form from someone who cannot change Knowledge', async () => {
    stubApi([]);
    show(null, false);
    expect(screen.getByText('Only owners and admins can change Knowledge.')).toBeTruthy();
  });
});
