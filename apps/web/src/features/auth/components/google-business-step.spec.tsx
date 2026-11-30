// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';

import { GoogleBusinessStep } from './google-business-step';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderStep() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <GoogleBusinessStep name="Rina Akter" />
    </QueryClientProvider>,
  );
}

it('shows the Google name locked and asks for the business name and offering', async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  renderStep();
  const name = screen.getByLabelText('Your name');
  expect((name as HTMLInputElement).value).toBe('Rina Akter');
  expect((name as HTMLInputElement).readOnly).toBe(true);
  await userEvent.click(screen.getByRole('button', { name: /Create a free account/ }));
  expect(await screen.findByText('Enter your business name.')).toBeTruthy();
  expect(screen.getByText('Choose what your business offers.')).toBeTruthy();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('creates the first shop on the free plan', async () => {
  const bodies: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_path: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return Response.json({ id: 'shop', name: 'Rina Fashion', slug: null, extensions: [] });
    }),
  );
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: { replace: vi.fn() },
  });
  renderStep();
  await userEvent.type(screen.getByLabelText('Business name'), 'Rina Fashion');
  await userEvent.click(screen.getByRole('radio', { name: /^Products/ }));
  await userEvent.click(screen.getByRole('button', { name: /Create a free account/ }));
  await waitFor(() => expect(bodies).toHaveLength(1));
  expect(bodies[0]).toMatchObject({
    name: 'Rina Fashion',
    offering: 'products',
    planCode: 'free',
  });
});
