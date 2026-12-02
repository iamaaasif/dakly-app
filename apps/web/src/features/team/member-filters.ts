import type { MemberResponse } from '@dakly/contracts/team';

import { formatPhone } from '@/lib/format-phone';

export type MemberFilters = { search?: string; role?: string; status?: 'active' | 'invited' };

export function parseMemberFilters(query: Record<string, unknown>): MemberFilters {
  const { search, role, status } = query;
  return {
    search: typeof search === 'string' ? search.slice(0, 100) : undefined,
    role: typeof role === 'string' ? role.slice(0, 100) : undefined,
    status: status === 'active' || status === 'invited' ? status : undefined,
  };
}

export function memberFilterParams(filters: MemberFilters) {
  const params = new URLSearchParams({ tab: 'members' });
  if (filters.search) params.set('search', filters.search);
  if (filters.role) params.set('role', filters.role);
  if (filters.status) params.set('status', filters.status);
  return params;
}

export function filterMembers(items: MemberResponse[], filters: MemberFilters) {
  const search = filters.search?.trim().toLowerCase();
  return items.filter((member) => {
    if (filters.status && filters.status !== member.status) return false;
    if (filters.role && filters.role !== (member.builtInRole ?? member.roleId)) return false;
    if (!search) return true;
    const displayPhone = member.phone ? formatPhone(member.phone) : null;
    return [member.name, member.phone, displayPhone, member.email].some((value) =>
      value?.toLowerCase().includes(search),
    );
  });
}
