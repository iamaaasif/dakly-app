import { builtInRoles } from '@dakly/contracts/stores';
import { memberListQuerySchema, type MemberResponse } from '@dakly/contracts/team';

import { formatPhone } from '@/lib/format-phone';

export type MemberFilters = { search?: string; role?: string; status?: 'active' | 'invited' };

export function parseMemberFilters(query: Record<string, unknown>): MemberFilters {
  const { search, role, status } = query;
  return {
    search: typeof search === 'string' ? search.slice(0, 100) : undefined,
    role: memberRoleFilter(role),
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

export function memberListParams(cursor: string | undefined, { role, status }: MemberFilters) {
  const params = new URLSearchParams({ limit: '50' });
  if (cursor) params.set('cursor', cursor);
  const builtInRole = builtInRoles.find((value) => role === value);
  if (builtInRole) params.set('builtInRole', builtInRole);
  else {
    const roleId = memberListQuerySchema.shape.roleId.safeParse(role);
    if (roleId.success && roleId.data) params.set('roleId', roleId.data);
  }
  if (status) params.set('status', status);
  return params;
}

function memberRoleFilter(role: unknown) {
  const roleId = memberListQuerySchema.shape.roleId.safeParse(role);
  return builtInRoles.find((value) => role === value) ?? (roleId.success ? roleId.data : undefined);
}

export function searchMembers(items: MemberResponse[], value?: string) {
  const search = value?.trim().toLowerCase();
  if (!search) return items;
  return items.filter((member) => {
    const displayPhone = member.phone ? formatPhone(member.phone) : null;
    return [member.name, member.phone, displayPhone, member.email].some((value) =>
      value?.toLowerCase().includes(search),
    );
  });
}
