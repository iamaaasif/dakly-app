'use client';
import { UsersRound } from 'lucide-react';
import Link from 'next/link';

import type { MemberListResponse } from '@dakly/contracts/team';
import { buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Table, TableBody, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import { useMembers } from '../api/members';
import type { useRoleOptions } from '../api/roles';
import {
  searchMembers,
  memberFilterParams,
  type MemberFilters as FilterValues,
} from '../member-filters';
import { roleLabels } from '../role-label';
import { MemberCard } from './member-card';
import { MemberFilters } from './member-filters';
import { TeamLoading } from './team-loading';
import { TeamPagination } from './team-pagination';
import { useSessionContext } from '@/lib/session-context';

export function MemberSeatsCard({ seats }: { seats: { used: number; limit: number } }) {
  const canViewBilling = useSessionContext().data?.currentStore?.canViewBilling;

  return (
    <Card className="space-y-2 p-4 shadow-none">
      <p className="text-sm font-semibold tabular-nums">
        {seats.used} of {seats.limit} seats used
      </p>
      <div
        role="meter"
        aria-valuemin={0}
        aria-valuemax={seats.limit}
        aria-valuenow={seats.used}
        aria-label="Team seats"
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
      >
        <div
          className="h-full rounded-full bg-primary"
          style={{ width: `${seats.limit ? Math.min(100, (seats.used / seats.limit) * 100) : 0}%` }}
        />
      </div>
      {seats.used >= seats.limit ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-xs text-warning">
            Your plan’s {seats.limit} team seats are in use. Remove a member or cancel an invitation
            to free a seat.
          </p>
          {canViewBilling && (
            <Link href="/billing/plans" className={buttonVariants({ variant: 'secondary' })}>
              View plans
            </Link>
          )}
        </div>
      ) : null}
    </Card>
  );
}

type MembersScreenProps = {
  cursor?: string;
  showSeats?: boolean;
  filters?: FilterValues;
  roleOptions?: ReturnType<typeof useRoleOptions>;
  onChangeFilters?: (next: FilterValues) => void;
};

export function MembersScreen({
  cursor,
  showSeats = true,
  filters = {},
  roleOptions,
  onChangeFilters,
}: MembersScreenProps) {
  const members = useMembers(cursor, filters);
  const access = useMemberListAccess();
  const customRoleNames = readRoleNames(roleOptions);
  return (
    <section aria-label="Team members">
      {showSeats && members.data ? <MemberSeatsCard seats={members.data.seats} /> : null}
      {!access.canEdit ? (
        <p className="border-b border-border px-4 py-3 text-sm text-text-muted">
          You can view the team. Team editing is not available with your current access.
        </p>
      ) : null}
      {onChangeFilters ? (
        <MemberFilters
          filters={filters}
          roles={roleOptionsForFilter(customRoleNames)}
          partial={Boolean(cursor || members.data?.nextCursor)}
          roleOptions={roleOptions}
          onChange={onChangeFilters}
        />
      ) : null}
      <MemberResults {...{ members, cursor, filters, customRoleNames }} {...access} />
    </section>
  );
}

type MemberResultsProps = Omit<Parameters<typeof MemberTable>[0], 'items'> & {
  members: ReturnType<typeof useMembers>;
  cursor?: string;
  filters: FilterValues;
};

function MemberResults({ members, cursor, filters, ...table }: MemberResultsProps) {
  if (members.isPending) return <TeamLoading />;
  if (members.error)
    return (
      <div className="p-4">
        <QueryError
          message={members.error.message}
          onRetry={() => void members.refetch()}
          retryLabel="Retry members"
        />
      </div>
    );
  const { items, nextCursor } = members.data;
  const shown = searchMembers(items, filters.search);
  const filtered = Boolean(filters.search || filters.role || filters.status);
  return (
    <>
      {shown.length ? (
        <MemberTable items={shown} {...table} />
      ) : (
        <EmptyMembers {...{ filtered, cursor }} />
      )}
      {Boolean(cursor || nextCursor) && (
        <div className="border-t border-border px-4">
          <TeamPagination
            path={`/team?${memberFilterParams(filters)}`}
            cursor={cursor}
            nextCursor={nextCursor}
          />
        </div>
      )}
    </>
  );
}

function EmptyMembers({ filtered, cursor }: { filtered: boolean; cursor?: string }) {
  const title = filtered ? 'No matching members' : 'No members on this page';
  let description = 'Team members will appear here.';
  if (filtered) description = 'Try a different search or filter.';
  else if (cursor) description = 'Return to the first page to see more team members.';
  return <EmptyState icon={UsersRound} title={title} description={description} />;
}

function MemberTable({
  items,
  canEdit,
  currentUserId,
  customRoleNames,
}: {
  items: MemberListResponse['items'];
  canEdit: boolean;
  currentUserId?: string;
  customRoleNames: Map<string, string>;
}) {
  return (
    <Table bare className="block lg:table">
      <caption className="sr-only">Team members</caption>
      <TableHeader className="sr-only lg:not-sr-only lg:table-header-group">
        <TableRow>
          <TableHead scope="col" className="pl-4">
            Member name
          </TableHead>
          <TableHead scope="col">Role</TableHead>
          <TableHead scope="col">Status and activity</TableHead>
          <TableHead scope="col" className="pr-4 text-right">
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="block lg:table-row-group">
        {items.map((member) => (
          <MemberCard
            key={member.id}
            member={member}
            canEdit={canEdit}
            currentUserId={currentUserId}
            customRoleName={customRoleNames.get(member.roleId ?? '')}
          />
        ))}
      </TableBody>
    </Table>
  );
}

function roleOptionsForFilter(custom: Map<string, string>) {
  return [...Object.entries(roleLabels), ...custom].map(([value, label]) => ({ value, label }));
}

function useMemberListAccess() {
  const { data } = useSessionContext();
  return { canEdit: Boolean(data?.currentStore?.canEditTeam), currentUserId: data?.user.id };
}

function readRoleNames(roles?: ReturnType<typeof useRoleOptions>) {
  return new Map(
    roles?.data?.pages.flatMap(({ items }) => items.map(({ id, name }) => [id, name])),
  );
}
