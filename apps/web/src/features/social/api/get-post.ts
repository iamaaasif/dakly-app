import { useQuery } from '@tanstack/react-query';

import type { PostResponse } from '@dakly/contracts/social';

import { socialKeys } from './social-keys';
import { useStoreRequest } from '@/lib/store-request';

// Photo links expire after 15 minutes. Refresh them while the editor holds its own form values.
const photoLinkRefreshMs = 10 * 60_000;

export function usePost(postId: string) {
  const { request, contextTag } = useStoreRequest();
  return useQuery<PostResponse>({
    queryKey: [...socialKeys.posts(contextTag), postId],
    enabled: Boolean(contextTag),
    staleTime: photoLinkRefreshMs,
    refetchInterval: ({ state }) => (state.data?.photos.length ? photoLinkRefreshMs : false),
    queryFn: ({ signal }) => request<PostResponse>(`/posts/${postId}`, { signal }),
  });
}
