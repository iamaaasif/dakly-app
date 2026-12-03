import { useMutation, useQuery } from '@tanstack/react-query';

import type {
  PhotoToolsAvailability,
  PhotoToolsInput,
  PostPhotoResponse,
} from '@dakly/contracts/social';

import { socialKeys } from './social-keys';
import { useStoreRequest } from '@/lib/store-request';

export function usePhotoToolsAvailability() {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: [...socialKeys.all(contextTag), 'photo-tools'],
    enabled: Boolean(contextTag),
    queryFn: () => request<PhotoToolsAvailability>('/post-photo-tools'),
  });
}

export function useEditPostPhoto() {
  const { request } = useStoreRequest();
  return useMutation({
    mutationFn: (body: PhotoToolsInput) =>
      request<PostPhotoResponse>('/post-photo-tools', { method: 'POST', body }),
  });
}
