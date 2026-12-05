import { useMutation, useQueryClient } from '@tanstack/react-query';

import type {
  ChangeConversationLabelInput,
  ConversationResponse,
  MarkNotCustomerInput,
  UpdateConversationInput,
} from '@dakly/contracts/chats';
import type { SetContactBlockedInput } from '@dakly/contracts/contacts';
import { useToast } from '@dakly/ui/toast';

import { patchConversationEverywhere } from './optimistic-conversation';
import { useStoreRequest } from '@/lib/store-request';

// Each action changes the row, the counts and the tabs, so every chats query is refreshed.
function useChatAction<Input>(
  send: (request: ReturnType<typeof useStoreRequest>['request'], input: Input) => Promise<unknown>,
  // What the chat looks like once the action works, shown before the server answers.
  expected?: (input: Input) => Partial<ConversationResponse>,
  conversationId?: string,
) {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  const showToast = useToast();
  return useMutation({
    mutationFn: (input: Input) => send(request, input),
    onMutate: (input) =>
      expected && conversationId
        ? patchConversationEverywhere(client, { contextTag, id: conversationId }, expected(input))
        : undefined,
    onError: (error, _input, rollBack) => {
      rollBack?.();
      showToast(error.message);
    },
    onSuccess: () => client.invalidateQueries({ queryKey: ['chats', contextTag] }),
  });
}

export function useUpdateConversation(id: string) {
  return useChatAction<UpdateConversationInput>(
    (request, body) =>
      request<ConversationResponse>(`/conversations/${id}`, { method: 'PATCH', body }),
    (change) => change,
    id,
  );
}

export function useMarkNotCustomer(id: string) {
  const { contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useChatAction<MarkNotCustomerInput>(async (request, body) => {
    const updated = await request<ConversationResponse>(`/conversations/${id}/not-a-customer`, {
      method: 'PATCH',
      body,
    });
    await client.invalidateQueries({ queryKey: ['customers', contextTag] });
    return updated;
  });
}

export function useSetChatContactBlocked(contactId: string) {
  const { contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useChatAction<SetContactBlockedInput>(async (request, body) => {
    await request<void>(`/contacts/${contactId}/blocked`, { method: 'PATCH', body });
    await client.invalidateQueries({ queryKey: ['customers', contextTag] });
  });
}

export function useChangeLabel(id: string) {
  return useChatAction<ChangeConversationLabelInput>((request, body) =>
    request<ConversationResponse>(`/conversations/${id}/labels`, { method: 'POST', body }),
  );
}

export function useTakeOverConversation(id: string) {
  return useChatAction<void>((request) =>
    request<ConversationResponse>(`/conversations/${id}/take-over`, { method: 'POST', body: {} }),
  );
}

export function useReturnToAi(id: string) {
  return useChatAction<void>((request) =>
    request<ConversationResponse>(`/conversations/${id}/return-to-ai`, { method: 'POST' }),
  );
}
