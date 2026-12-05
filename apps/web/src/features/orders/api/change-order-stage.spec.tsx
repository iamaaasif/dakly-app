// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { it, expect, vi } from 'vitest';

import { ToastProvider } from '@dakly/ui/toast';

import { useOrderStage } from './change-order-stage';
import { orderDetailKey } from './get-order';

const request = vi.hoisted(() => vi.fn());
vi.mock('@/lib/store-request', () => ({
  useStoreRequest: () => ({ request, contextTag: 'shop-a' }),
}));

it.each([false, true])(
  'keeps disposed order data out of the cache (reopened: %s)',
  async (reopened) => {
    const client = new QueryClient();
    const key = orderDetailKey('shop-a', 'order-id');
    const savedOrder = { id: 'order-id', stage: 'on_hold' };
    const newDetail = { id: 'order-id', stage: 'cancelled' };
    let finish!: () => void;
    request.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () => resolve(savedOrder);
        }),
    );
    client.setQueryData(key, { id: 'order-id', stage: 'to_confirm' });
    const onSaved = vi.fn();
    const { result, unmount } = renderHook(() => useOrderStage(onSaved), {
      wrapper: ({ children }: PropsWithChildren) => (
        <ToastProvider>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </ToastProvider>
      ),
    });
    act(() =>
      result.current.mutate({ id: 'order-id', body: { to: 'on_hold', reason: 'pre_order' } }),
    );
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    client.removeQueries({ queryKey: key });
    client.getMutationCache().clear();
    if (reopened) client.setQueryData(key, newDetail);
    finish();
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(client.getQueryData(key)).toEqual(reopened ? newDetail : undefined);
    unmount();
    client.clear();
    request.mockClear();
  },
);

it('shows the new stage at once and puts the old one back when the save fails', async () => {
  const client = new QueryClient();
  const key = orderDetailKey('shop-a', 'order-id');
  let fail!: () => void;
  request.mockImplementationOnce(
    () =>
      new Promise((_resolve, reject) => {
        fail = () => reject(new Error('Out of stock'));
      }),
  );
  client.setQueryData(key, { id: 'order-id', stage: 'to_confirm' });
  const { result } = renderHook(() => useOrderStage(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <ToastProvider>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </ToastProvider>
    ),
  });
  act(() => result.current.mutate({ id: 'order-id', body: { to: 'to_pack' } }));
  await waitFor(() =>
    expect(client.getQueryData(key)).toEqual({ id: 'order-id', stage: 'to_pack' }),
  );
  fail();
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(client.getQueryData(key)).toEqual({ id: 'order-id', stage: 'to_confirm' });
});
