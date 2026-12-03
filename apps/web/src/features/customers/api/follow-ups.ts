import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import type {
  ChangeFollowUp,
  CreateFollowUp,
  FollowUp,
  FollowUpAssignee,
  FollowUpPage,
} from '@dakly/contracts/customer-follow-ups';

import { customersKeys } from './customers-keys';
import { useStoreRequest } from '@/lib/store-request';

export function useFollowUps(contactId: string) {
  const { request, contextTag } = useStoreRequest();
  return useInfiniteQuery({
    queryKey: customersKeys.profile(contextTag, contactId, 'follow-ups'),
    enabled: Boolean(contextTag),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page: FollowUpPage) => page.nextCursor ?? undefined,
    queryFn: ({ pageParam, signal }) =>
      request<FollowUpPage>(
        `/contacts/${contactId}/follow-ups${pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : ''}`,
        { signal },
      ),
  });
}

export function useFollowUpAssignees(enabled: boolean) {
  const { request, contextTag } = useStoreRequest();
  return useQuery({
    queryKey: ['customers', contextTag, 'follow-up-assignees'],
    enabled: Boolean(contextTag) && enabled,
    queryFn: ({ signal }) =>
      request<FollowUpAssignee[]>('/contacts/follow-up-assignees', { signal }),
  });
}

export function useCreateFollowUp(contactId: string) {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateFollowUp) =>
      request<FollowUp>(`/contacts/${contactId}/follow-ups`, { body }),
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: customersKeys.profile(contextTag, contactId, 'follow-ups'),
      }),
  });
}

export function useChangeFollowUp(contactId: string, followUpId: string) {
  const { request, contextTag } = useStoreRequest();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ChangeFollowUp) =>
      request<FollowUp>(`/contacts/${contactId}/follow-ups/${followUpId}`, {
        method: 'PATCH',
        body,
      }),
    onSettled: () =>
      client.invalidateQueries({
        queryKey: customersKeys.profile(contextTag, contactId, 'follow-ups'),
      }),
  });
}
