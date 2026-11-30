// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FormProvider } from 'react-hook-form';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { usePostForm } from '../post-editor/use-post-form';
import { PictureStep } from './picture-step';
import { startingBrief } from './use-brief';
import { sessionContextKey } from '@/lib/session-context';

const productId = '44444444-4444-4444-8444-444444444444';
const drawings: Record<string, unknown>[] = [];

function Harness({ withProduct }: { withProduct: boolean }) {
  const form = usePostForm([], {
    brief: { ...startingBrief, productId: withProduct ? productId : null },
  });
  const uploads = { photos: [], add: vi.fn() };
  return (
    <FormProvider {...form}>
      <PictureStep
        accounts={[]}
        preview={{ uploads } as unknown as Parameters<typeof PictureStep>[0]['preview']}
      />
    </FormProvider>
  );
}

function show(withProduct = true) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (!url.endsWith('/post-pictures')) return new Response(null, { status: 404 });
    drawings.push(JSON.parse(init.body as string));
    const id = `picture-${drawings.length}`;
    return Response.json(
      { id, url: `https://files.test/${id}.jpg` },
      { headers: { 'x-session-context': 'verified' } },
    );
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, { contextTag: 'verified', currentStore: {} });
  render(
    <QueryClientProvider client={client}>
      <Harness withProduct={withProduct} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  drawings.length = 0;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('draws the Clean picture from the brief when the owner arrives', async () => {
  show();
  await vi.waitFor(() => expect(drawings).toHaveLength(1));
  expect(drawings[0]).toEqual({
    productId,
    style: 'clean',
    language: 'bangla',
    discountPercent: 15,
    instructions: [],
  });
  expect(await screen.findByRole('button', { name: 'Clean', pressed: true })).toBeTruthy();
});

it('draws a style only when it is chosen', async () => {
  const user = userEvent.setup();
  show();
  await vi.waitFor(() => expect(drawings).toHaveLength(1));
  await user.click(await screen.findByRole('button', { name: 'Sale' }));
  await vi.waitFor(() => expect(drawings).toHaveLength(2));
  expect(drawings[1]).toMatchObject({ style: 'sale' });
  await user.click(screen.getByRole('button', { name: 'Clean' }));
  expect(drawings).toHaveLength(2);
});

it('sends what the owner asks to change and draws again', async () => {
  const user = userEvent.setup();
  show();
  await vi.waitFor(() => expect(drawings).toHaveLength(1));
  await user.type(screen.getByLabelText('What should Dakly AI change?'), 'softer colours');
  await user.click(screen.getByRole('button', { name: 'Send the change' }));
  await vi.waitFor(() => expect(drawings).toHaveLength(2));
  expect(drawings[1]).toMatchObject({ style: 'clean', instructions: ['softer colours'] });
});

it('asks for a product in step 1 when the post has none', async () => {
  show(false);
  expect(await screen.findByText(/Pick a product in step 1/)).toBeTruthy();
  expect(drawings).toHaveLength(0);
});

it('shows what a picture costs before it is drawn', async () => {
  show();
  await vi.waitFor(() => expect(drawings).toHaveLength(1));
  expect(screen.getAllByText(/Tap to draw · 4 credits/).length).toBeGreaterThan(0);
  expect(screen.getByRole('button', { name: /Regenerate/ }).textContent).toContain('4 credits');
});
