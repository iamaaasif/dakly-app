// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { expect, it, vi } from 'vitest';

import { useOrders } from './orders';

const store = vi.hoisted(() => ({ tag: 'shop-a', request: vi.fn() }));
vi.mock('@/lib/store-request', () => ({
  useStoreRequest: () => ({ request: store.request, contextTag: store.tag }),
}));
vi.mock('@/lib/session-context', () => ({
  useSessionContext: () => ({ data: { currentStore: { canViewOrders: true } } }),
}));

it('keeps the last page while filtering one shop and clears it on shop change', () => {
  const client = new QueryClient();
  const firstPage = { counts: { to_confirm: 17 }, orders: [] };
  store.request.mockImplementation(() => new Promise(() => {}));
  client.setQueryData(['orders', 'shop-a', '||', { limit: 1 }], firstPage);
  const { result, rerender, unmount } = renderHook(({ limit }) => useOrders({ limit }), {
    initialProps: { limit: 1 },
    wrapper: ({ children }: PropsWithChildren) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });

  expect(result.current.data).toEqual(firstPage);
  rerender({ limit: 2 });
  expect(result.current.isPlaceholderData).toBe(true);
  expect(result.current.data).toEqual(firstPage);
  store.tag = 'shop-b';
  rerender({ limit: 2 });
  expect(result.current.isPlaceholderData).toBe(false);
  expect(result.current.data).toBeUndefined();
  unmount();
  client.clear();
});
