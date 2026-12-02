import { useInfiniteQuery } from '@tanstack/react-query';

import type { SessionContext, UserStorePage } from '@dakly/contracts/sessions';

import { storeSwitcherKeys } from './store-switcher-keys';
import { apiRequest } from '@/lib/api-client';

export function useStoreOptions(session: SessionContext) {
  const shops = useInfiniteQuery({
    queryKey: storeSwitcherKeys.stores(session.contextTag),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      apiRequest<UserStorePage>(`/me/stores?limit=50${pageParam ? `&after=${pageParam}` : ''}`, {
        signal,
        contextTag: session.contextTag,
      }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: session.hasMemberships,
    retry: false,
  });
  const options = shops.data?.pages.flatMap((page) => page.items) ?? [];
  const current = session.currentStore;
  if (current && !options.some((shop) => shop.storeId === current.storeId))
    options.unshift(current);
  return { shops, options };
}
