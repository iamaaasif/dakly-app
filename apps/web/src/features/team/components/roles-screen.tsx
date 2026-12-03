'use client';
import { Shield } from 'lucide-react';

import type { RoleListResponse } from '@dakly/contracts/team';
import { Badge } from '@dakly/ui/badge';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import { useRoles } from '../api/roles';
import { builtInRoleDescriptions, roleLabels } from '../role-label';
import { PermissionSummary } from './permission-summary';
import { RoleCard } from './role-card';
import { TeamLoading } from './team-loading';
import { TeamPagination } from './team-pagination';
import { useSessionContext } from '@/lib/session-context';

export function RolesScreen({ cursor }: { cursor?: string }) {
  const roles = useRoles(cursor);
  const { data: context } = useSessionContext();

  if (roles.isPending) return <TeamLoading />;
  if (roles.error)
    return (
      <div className="p-4">
        <QueryError
          message={roles.error.message}
          onRetry={() => void roles.refetch()}
          retryLabel="Retry roles"
        />
      </div>
    );
  const { builtInRoles, items, nextCursor } = roles.data;
  const canEdit = Boolean(context?.currentStore?.canEditTeam);

  return (
    <section aria-label="Team roles">
      <p className="border-b border-border px-4 py-3 text-sm text-text-muted">
        Built-in roles are read-only.
      </p>
      {builtInRoles.length || items.length ? (
        <Table bare className="block lg:table">
          <caption className="sr-only">Team roles</caption>
          <TableHeader className="sr-only lg:not-sr-only lg:table-header-group">
            <TableRow>
              <TableHead scope="col" className="w-2/5 pl-4">
                Role name
              </TableHead>
              <TableHead scope="col">Permissions</TableHead>
              <TableHead scope="col" className="pr-4 text-right">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="block lg:table-row-group">
            {builtInRoles.map(({ builtInRole, permissions }) => (
              <BuiltInRoleRow key={builtInRole} role={builtInRole} permissions={permissions} />
            ))}
            {items.map((role) => (
              <RoleCard key={role.id} role={role} canEdit={canEdit} />
            ))}
          </TableBody>
        </Table>
      ) : (
        <EmptyState icon={Shield} title="No roles on this page" />
      )}
      {cursor || nextCursor ? (
        <div className="border-t border-border px-4">
          <TeamPagination path="/team?tab=roles" cursor={cursor} nextCursor={nextCursor} />
        </div>
      ) : null}
    </section>
  );
}

function BuiltInRoleRow({
  role: builtInRole,
  permissions,
}: {
  role: RoleListResponse['builtInRoles'][number]['builtInRole'];
  permissions: RoleListResponse['builtInRoles'][number]['permissions'];
}) {
  return (
    <TableRow className="grid gap-2 p-4 lg:table-row lg:p-0">
      <TableCell className="p-0 align-top lg:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold">{roleLabels[builtInRole]}</h3>
          <Badge variant="neutral">Built-in</Badge>
        </div>
        <p className="mt-1 text-sm text-text-muted">{builtInRoleDescriptions[builtInRole]}</p>
      </TableCell>
      <TableCell className="p-0 align-top lg:p-3">
        <PermissionSummary permissions={permissions} />
      </TableCell>
      <TableCell className="hidden lg:table-cell" />
    </TableRow>
  );
}
