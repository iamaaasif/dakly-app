import { useQuery } from '@tanstack/react-query';

import type { ContentPiece } from '@dakly/contracts/content';

import { campaignKeys } from './campaigns-key';
import { useStoreRequest } from '@/lib/store-request';

// A campaign can start from a piece saved in Content Studio. Only its text is read.
export function useStartingText(pieceId: string | undefined) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: campaignKeys.startingText(contextTag, pieceId),
    enabled: Boolean(contextTag && pieceId),
    queryFn: async ({ signal }) =>
      (await request<ContentPiece>(`/content-pieces/${pieceId}`, { signal })).body,
  });
}
