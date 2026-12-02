// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';

import { WhatsAppTemplatesScreen } from './whatsapp-templates-screen';
import { sessionContextKey } from '@/lib/session-context';

const search = vi.hoisted(() => ({ value: '' }));
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(search.value),
  usePathname: () => '/integrations/whatsapp-templates',
  useRouter: () => ({ replace: vi.fn() }),
}));

const template = (overrides: Partial<WhatsAppTemplate>): WhatsAppTemplate => ({
  id: '44444444-4444-4444-8444-444444444444',
  name: 'eid_offer',
  language: 'bn',
  category: 'marketing',
  status: 'approved',
  rejectionReason: null,
  qualityRating: 'green',
  headerText: null,
  hasMediaHeader: false,
  headerFormat: null,
  body: 'ঈদ মোবারক {{1}}!',
  bodyExamples: ['রিনা'],
  footer: null,
  buttons: [],
  updatedAt: '2026-11-30T06:00:00.000Z',
  ...overrides,
});

const headerFileId = '5f0b7a52-3a3b-4a6e-9d8b-2f2f2f2f2f2f';
const requests: { method: string; url: string; body?: string }[] = [];
function show(items: WhatsAppTemplate[], canEdit = true) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push({ method: init.method ?? 'GET', url, body: init.body as string | undefined });
    if (url.endsWith('/header-image/upload-url'))
      return Response.json(
        { fileId: headerFileId, uploadUrl: 'https://files.example.test/upload' },
        { headers: { 'x-session-context': 'verified' } },
      );
    if (url === 'https://files.example.test/upload') return new Response(null, { status: 200 });
    return Response.json(url.endsWith('/sync') ? { items } : { items }, {
      headers: { 'x-session-context': 'verified' },
    });
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: { canEditStoreSettings: canEdit },
  });
  render(
    <QueryClientProvider client={client}>
      <WhatsAppTemplatesScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  requests.length = 0;
  search.value = '';
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('shows each template with its status and the filled-in example', async () => {
  show([
    template({}),
    template({
      id: '55555555-5555-4555-8555-555555555555',
      name: 'sale',
      body: 'Big sale',
      bodyExamples: [],
      status: 'rejected',
      rejectionReason: 'Meta could not read the message layout.',
    }),
  ]);
  expect(await screen.findByText('eid_offer')).toBeTruthy();
  expect(screen.getByText('ঈদ মোবারক রিনা!')).toBeTruthy();
  expect(screen.getAllByText('Approved').length).toBeGreaterThan(1);
  expect(screen.getAllByText('Rejected').length).toBeGreaterThan(1);
  expect(screen.getByText('Meta could not read the message layout.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Fix and send again' })).toBeTruthy();
});

it('reads Meta once when the owner opens the page', async () => {
  show([template({})]);
  await screen.findByText('eid_offer');
  await waitFor(() =>
    expect(requests.filter(({ url }) => url.endsWith('/whatsapp-templates/sync'))).toHaveLength(1),
  );
});

it('filters by the status in the address', async () => {
  search.value = 'status=rejected';
  show([template({}), template({ id: 'x', name: 'sale', status: 'rejected' })]);
  expect(await screen.findByText('sale')).toBeTruthy();
  expect(screen.queryByText('eid_offer')).toBeNull();
});

it('hides edit actions from a member who cannot edit settings', async () => {
  show([template({ status: 'rejected' })], false);
  await screen.findByText('eid_offer');
  expect(screen.queryByRole('button', { name: 'New template' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Fix and send again' })).toBeNull();
  expect(requests.some(({ url }) => url.endsWith('/sync'))).toBe(false);
});

it('shows the empty state before the first template', async () => {
  show([]);
  expect(await screen.findByText('No templates yet')).toBeTruthy();
});

it('asks for one example per variable and sends the template', async () => {
  const user = userEvent.setup();
  show([]);
  await user.click(await screen.findByRole('button', { name: /New template/ }));
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByLabelText('Template name'), 'eid_offer');
  await user.click(within(dialog).getByLabelText('Message'));
  await user.paste('ঈদ মোবারক {{1}}! আজ ছাড়।');
  await user.type(within(dialog).getByLabelText('Example for {{1}}'), 'রিনা');
  await user.click(within(dialog).getByRole('button', { name: 'Send to Meta for review' }));
  await waitFor(() =>
    expect(
      requests.some(({ method, url }) => method === 'POST' && url.endsWith('/whatsapp-templates')),
    ).toBe(true),
  );
  const sent = requests.find(
    ({ method, url }) => method === 'POST' && url.endsWith('/whatsapp-templates'),
  );
  expect(JSON.parse(sent?.body ?? '{}')).toMatchObject({
    name: 'eid_offer',
    language: 'bn',
    category: 'marketing',
    bodyExamples: ['রিনা'],
  });
});

it('blocks a body that starts with a variable before it reaches Meta', async () => {
  const user = userEvent.setup();
  show([]);
  await user.click(await screen.findByRole('button', { name: /New template/ }));
  const dialog = screen.getByRole('dialog');
  await user.type(within(dialog).getByLabelText('Template name'), 'x');
  await user.click(within(dialog).getByLabelText('Message'));
  await user.paste('{{1}} আপনার অর্ডার তৈরি');
  await user.type(within(dialog).getByLabelText('Example for {{1}}'), 'রিনা');
  await user.click(within(dialog).getByRole('button', { name: 'Send to Meta for review' }));
  expect(
    await within(dialog).findByText('The message cannot start or end with a variable'),
  ).toBeTruthy();
  expect(
    requests.some(({ method, url }) => method === 'POST' && url.endsWith('/whatsapp-templates')),
  ).toBe(false);
});

it('warns that editing an approved template pauses campaigns that use it', async () => {
  const user = userEvent.setup();
  show([template({})]);
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  expect(
    within(screen.getByRole('dialog')).getByText(
      'Campaigns using this template wait until Meta approves the change.',
    ),
  ).toBeTruthy();
});

it('uploads the chosen header picture and names it when the template is sent', async () => {
  const user = userEvent.setup();
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:preview', revokeObjectURL: () => {} }),
  );
  show([]);
  await user.click(await screen.findByRole('button', { name: /New template/ }));
  const dialog = screen.getByRole('dialog');
  await user.upload(
    within(dialog).getByLabelText('Header picture'),
    new File(['abc'], 'eid.jpg', { type: 'image/jpeg' }),
  );
  expect(within(dialog).getByText('eid.jpg')).toBeTruthy();
  expect(within(dialog).getByRole('img', { name: 'Header picture' })).toBeTruthy();
  await user.type(within(dialog).getByLabelText('Template name'), 'eid_offer');
  await user.click(within(dialog).getByLabelText('Message'));
  await user.paste('ঈদ মোবারক! আজ সব পণ্যে ছাড়।');
  await user.click(within(dialog).getByRole('button', { name: 'Send to Meta for review' }));
  await waitFor(() =>
    expect(
      requests.some(({ method, url }) => method === 'POST' && url.endsWith('/whatsapp-templates')),
    ).toBe(true),
  );
  const upload = requests.find(({ url }) => url.endsWith('/header-image/upload-url'));
  expect(JSON.parse(upload?.body ?? '{}')).toEqual({ contentType: 'image/jpeg', sizeBytes: 3 });
  const sent = requests.find(
    ({ method, url }) => method === 'POST' && url.endsWith('/whatsapp-templates'),
  );
  expect(JSON.parse(sent?.body ?? '{}').headerImage).toEqual({
    fileId: headerFileId,
    contentType: 'image/jpeg',
    sizeBytes: 3,
  });
});

it('refuses a header picture that is not a JPEG or PNG', async () => {
  const user = userEvent.setup({ applyAccept: false });
  show([]);
  await user.click(await screen.findByRole('button', { name: /New template/ }));
  const dialog = screen.getByRole('dialog');
  await user.upload(
    within(dialog).getByLabelText('Header picture'),
    new File(['abc'], 'eid.webp', { type: 'image/webp' }),
  );
  expect(await within(dialog).findByText('Choose a JPEG or PNG picture up to 5 MB.')).toBeTruthy();
  expect(within(dialog).queryByText('eid.webp')).toBeNull();
});

it('has no header picture field when fixing a template', async () => {
  const user = userEvent.setup();
  show([template({ status: 'rejected' })]);
  await user.click(await screen.findByRole('button', { name: 'Fix and send again' }));
  expect(within(screen.getByRole('dialog')).queryByLabelText('Header picture')).toBeNull();
});
