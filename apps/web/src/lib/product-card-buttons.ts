import { useQuery } from '@tanstack/react-query';

import type { ProductCardButtons } from '@dakly/contracts/product-card';

import { useStoreRequest } from './store-request';

export const productCardButtonsKey = ['product-card-buttons'] as const;

export function useProductCardButtons() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: [...productCardButtonsKey, contextTag],
    enabled: Boolean(contextTag),
    retry: false,
    queryFn: ({ signal }) => request<ProductCardButtons>('/store/product-card-buttons', { signal }),
  });
}
