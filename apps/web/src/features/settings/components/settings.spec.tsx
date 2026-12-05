// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { defaultProductCardButtons } from '@dakly/contracts/product-card';

import { SettingsScreen } from './settings-screen';
import { sessionContextKey } from '@/lib/session-context';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams() }));

const store = {
  id: 'shop',
  name: 'Books',
  slug: null,
  extensions: ['sales'],
  legalName: 'Books Ltd',
  businessType: 'Books',
  websiteUrl: null,
  phone: null,
  email: null,
  address: null,
  district: 'Dhaka',
  vatBin: null,
  tradeLicenceNumber: null,
  productCardButtons: defaultProductCardButtons,
};
function show(tab: 'store') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: { canViewStoreSettings: true, canEditStoreSettings: true },
  });
  render(
    <QueryClientProvider client={client}>
      <SettingsScreen tab={tab} />
    </QueryClientProvider>,
  );
  return client;
}

it('previews renamed buttons and saves only product card settings', async () => {
  let written: unknown;
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    if (init.method === 'PATCH') written = JSON.parse(String(init.body));
    return Response.json(
      { ...store, ...(written as object) },
      {
        headers: { 'x-session-context': 'verified' },
      },
    );
  });
  show('store');
  const user = userEvent.setup();
  const label = await screen.findByRole('textbox', { name: 'Order now button label' });
  await user.clear(label);
  await user.type(label, 'Buy this');
  await user.click(screen.getByRole('checkbox', { name: 'Show See sizes' }));
  expect(screen.getByText('Buy this')).toBeTruthy();
  expect(screen.queryByText('See sizes', { selector: 'li' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Save buttons' }));
  await screen.findByText('Button settings saved.');
  expect(written).toEqual({
    productCardButtons: {
      ...defaultProductCardButtons,
      order: { enabled: true, label: 'Buy this' },
      sizes: { enabled: false, label: 'See sizes' },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it('sends only changed fields, clears nullable values and retains a draft on ordinary refetch', async () => {
  let unavailable = false;
  const writes: unknown[] = [];
  vi.stubGlobal(
    'BroadcastChannel',
    class {
      postMessage() {}
      close() {}
    },
  );
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    expect(init.headers).toMatchObject({ 'X-Session-Context': 'verified' });
    if (unavailable)
      return Response.json(
        { error: { code: 'UNAVAILABLE', message: 'Could not refresh settings' } },
        { status: 503 },
      );
    if (init.method === 'PATCH') writes.push(JSON.parse(String(init.body)));
    return Response.json(store, { headers: { 'x-session-context': 'verified' } });
  });
  const client = show('store');
  const user = userEvent.setup();
  expect(await screen.findByText('Bangladeshi taka (BDT · ৳)')).toBeTruthy();
  const field = await screen.findByLabelText('Legal name');
  await user.clear(field);
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['store-settings'] });
  });
  expect(screen.getByLabelText('Legal name')).toBe(field);
  expect(field).toHaveProperty('value', '');
  unavailable = true;
  await act(async () => {
    await client.invalidateQueries({ queryKey: ['store-settings'] });
  });
  await screen.findByText('Could not refresh settings');
  expect(screen.getByLabelText('Legal name')).toBe(field);
  expect(field).toHaveProperty('value', '');
  unavailable = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.queryByText('Could not refresh settings')).toBeNull());
  await user.click(screen.getByRole('button', { name: 'Save store information' }));
  await waitFor(() => expect(writes).toEqual([{ legalName: null }]));
});

it('normalizes a website, saves only the website, and clears it with null', async () => {
  const writes: unknown[] = [];
  let saved = { ...store, websiteUrl: 'https://old.example.test' as string | null };
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    if (init.method === 'PATCH') {
      expect(path).toBe('/api/store');
      const input = JSON.parse(String(init.body)) as { websiteUrl: string | null };
      writes.push(input);
      saved = { ...saved, ...input };
    }
    return Response.json(saved, { headers: { 'x-session-context': 'verified' } });
  });

  show('store');
  const user = userEvent.setup();
  const website = await screen.findByRole('textbox', { name: 'Website' });
  expect(website).toHaveProperty('value', 'https://old.example.test');
  const save = screen.getByRole('button', { name: 'Save store information' });
  await user.clear(website);
  await user.type(website, 'shop.example.test');
  await user.click(save);
  await waitFor(() => expect(website).toHaveProperty('value', 'https://shop.example.test'));
  await user.clear(website);
  await user.click(save);
  await waitFor(() =>
    expect(writes).toEqual([{ websiteUrl: 'https://shop.example.test' }, { websiteUrl: null }]),
  );
});
