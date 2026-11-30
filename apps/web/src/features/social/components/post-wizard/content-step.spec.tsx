// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FormProvider, useForm } from 'react-hook-form';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createPostSchema, type CreatePostInput } from '@dakly/contracts/social';

import { ContentStep } from './content-step';
import { sessionContextKey } from '@/lib/session-context';

const productId = '44444444-4444-4444-8444-444444444444';
const requests: { url: string; body: Record<string, unknown> }[] = [];
let replies: string[] = [];

function Wrapper({ caption }: { caption: string | null }) {
  const form = useForm<CreatePostInput>({
    defaultValues: createPostSchema.parse({
      caption,
      brief: {
        postType: 'winter_sale',
        discountPercent: 15,
        productId,
        language: 'banglish',
        description: 'Maroon kurti',
      },
    }),
  });
  return (
    <FormProvider {...form}>
      <ContentStep />
    </FormProvider>
  );
}

function show(caption: string | null) {
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    requests.push({ url, body: JSON.parse(init.body as string) });
    return Response.json(
      { options: [replies.shift() ?? 'Done'], aiRunId: 'run' },
      { headers: { 'x-session-context': 'verified' } },
    );
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(sessionContextKey, { contextTag: 'verified', currentStore: {} });
  render(
    <QueryClientProvider client={client}>
      <Wrapper caption={caption} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  requests.length = 0;
  replies = [];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('writes the first post from step 1 and shows it with its length', async () => {
  replies = ['শীতের সেল শুরু, ১৫% ছাড়'];
  show(null);
  expect(await screen.findByDisplayValue('শীতের সেল শুরু, ১৫% ছাড়')).toBeTruthy();
  expect(requests).toHaveLength(1);
  expect(requests[0]?.body).toMatchObject({
    operation: 'generate',
    single: true,
    language: 'banglish',
    productId,
    discountPercent: 15,
    topic: 'Winter Sale: Maroon kurti',
  });
  expect(screen.getByText('24 characters')).toBeTruthy();
});

it('keeps a post that is already written and does not call the writer', () => {
  show('Maroon kurti, order now');
  expect(screen.getByDisplayValue('Maroon kurti, order now')).toBeTruthy();
  expect(requests).toHaveLength(0);
});

it('sends the typed instruction with the current text and replaces the post', async () => {
  const user = userEvent.setup();
  replies = ['Maroon kurti, ৳1,850'];
  show('Maroon kurti, order now');
  await user.type(screen.getByLabelText('What should Dakly AI change?'), 'দামটা যোগ করো');
  await user.click(screen.getByRole('button', { name: 'Change the post' }));
  expect(await screen.findByDisplayValue('Maroon kurti, ৳1,850')).toBeTruthy();
  expect(requests[0]?.body).toMatchObject({
    operation: 'revise',
    body: 'Maroon kurti, order now',
    instruction: 'দামটা যোগ করো',
    productId,
    discountPercent: 15,
  });
  expect((screen.getByLabelText('What should Dakly AI change?') as HTMLInputElement).value).toBe(
    '',
  );
});

it('writes a new post from step 1 on Regenerate', async () => {
  const user = userEvent.setup();
  replies = ['New text'];
  show('Old text');
  await user.click(screen.getByRole('button', { name: 'Regenerate' }));
  expect(await screen.findByDisplayValue('New text')).toBeTruthy();
  expect(requests[0]?.body).toMatchObject({ operation: 'generate' });
});

it('lets the owner type over any word', async () => {
  const user = userEvent.setup();
  show('Maroon kurti');
  await user.type(screen.getByLabelText('Post text'), ' now');
  expect(screen.getByDisplayValue('Maroon kurti now')).toBeTruthy();
  expect(requests).toHaveLength(0);
});
