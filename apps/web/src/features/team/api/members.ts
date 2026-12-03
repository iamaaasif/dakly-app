import { useQuery } from '@tanstack/react-query';

import type { MemberListResponse } from '@dakly/contracts/team';

import { memberListParams, type MemberFilters } from '../member-filters';
import { teamKeys } from './team-keys';
import { useStoreRequest } from '@/lib/store-request';

export function useMembers(cursor?: string, filters: MemberFilters = {}) {
  const { request, contextTag } = useStoreRequest();
  const query = memberListParams(cursor, filters).toString();
  return useQuery({
    queryKey: teamKeys.members(contextTag, query),
    queryFn: ({ signal }) => request<MemberListResponse>(`/members?${query}`, { signal }),
    enabled: Boolean(contextTag),
  });
}
