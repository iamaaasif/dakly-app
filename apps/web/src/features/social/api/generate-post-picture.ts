import { useMutation } from '@tanstack/react-query';

import type { GeneratePostPictureInput, PostPictureResponse } from '@dakly/contracts/post-picture';

import { useStoreRequest } from '@/lib/store-request';

export function useGeneratePostPicture() {
  const { request } = useStoreRequest();
  return useMutation({
    gcTime: 0,
    mutationFn: (input: GeneratePostPictureInput) =>
      request<PostPictureResponse>('/post-pictures', { method: 'POST', body: input }),
  });
}
