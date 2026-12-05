import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { OrderDetail, OrderStageChange } from '@dakly/contracts/orders';
import { useToast } from '@dakly/ui/toast';

import { orderDetailKey, prepareOrderRefresh } from './get-order';
import { useStoreRequest } from '@/lib/store-request';

// These moves change only the stage badge and the buttons; the others bring a courier, a refund or
// a stock return that only the server can fill in.
const stageOnlyMoves = new Set<OrderStageChange['to']>([
  'to_confirm',
  'to_pack',
  'on_hold',
  'cancelled',
  'delivered',
]);

export function useOrderStage(onSaved?: () => void) {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  const showToast = useToast();
  return useMutation({
    onMutate: async ({ id, body }: { id: string; body: OrderStageChange }) => {
      const refresh = prepareOrderRefresh(client, contextTag, id);
      const key = orderDetailKey(contextTag, id);
      const previous = client.getQueryData<OrderDetail>(key);
      if (previous && stageOnlyMoves.has(body.to)) {
        await client.cancelQueries({ queryKey: key });
        client.setQueryData<OrderDetail>(key, {
          ...previous,
          stage: body.to as OrderDetail['stage'],
        });
      }
      return { refresh, key, previous };
    },
    mutationFn: ({ id, body }: { id: string; body: OrderStageChange }) =>
      request<OrderDetail>(`/orders/${id}/stage`, { method: 'POST', body }),
    onError: (error, _input, saved) => {
      if (saved?.previous) client.setQueryData(saved.key, saved.previous);
      showToast(error.message);
    },
    onSuccess: async (order, _input, saved) => {
      await saved?.refresh(order);
      onSaved?.();
    },
  });
}
