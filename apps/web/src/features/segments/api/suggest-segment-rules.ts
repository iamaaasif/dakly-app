import { useMutation } from '@tanstack/react-query';

import type { SuggestSegmentRulesResponse } from '@dakly/contracts/segments';

import { useStoreRequest } from '@/lib/store-request';

// Nothing is saved: the rules go into the form for the owner to check and change.
export function useSuggestSegmentRules() {
  const { request } = useStoreRequest();
  return useMutation({
    mutationFn: (sentence: string) =>
      request<SuggestSegmentRulesResponse>('/segments/suggest-rules', {
        method: 'POST',
        body: { sentence },
      }),
  });
}
