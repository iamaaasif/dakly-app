import { useMutation } from '@tanstack/react-query';

import type { CustomerVoiceDraft, CustomerVoiceInput } from '@dakly/contracts/customer-voice';

import { useStoreRequest } from '@/lib/store-request';

export function useVoiceContact() {
  const { request } = useStoreRequest();
  return useMutation({
    mutationFn: (input: CustomerVoiceInput) =>
      request<CustomerVoiceDraft>('/contacts/voice-drafts', { body: input }),
  });
}
