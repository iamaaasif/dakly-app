import { useQuery } from '@tanstack/react-query';

import type { ProductListResponse } from '@dakly/contracts/products';

import { socialKeys } from './social-keys';
import { useSessionContext } from '@/lib/session-context';
import { useStoreRequest } from '@/lib/store-request';

export type ProductChoice = { id: string; name: string };

// The first page holds enough products to choose from; a post names at most one.
export function useProductChoices() {
  const { request, contextTag } = useStoreRequest();
  const { data } = useSessionContext();
  return useQuery({
    queryKey: socialKeys.productChoices(contextTag),
    enabled: Boolean(contextTag && data?.currentStore?.canViewProducts),
    queryFn: async ({ signal }): Promise<ProductChoice[]> => {
      const page = await request<ProductListResponse>('/products?limit=50', { signal });
      return page.items.map(({ id, name }) => ({ id, name }));
    },
  });
}
