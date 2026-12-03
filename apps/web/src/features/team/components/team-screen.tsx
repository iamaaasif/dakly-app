'use client';
import { Shield, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import {
  memberListQuerySchema,
  type MemberListResponse,
  type RoleListResponse,
} from '@dakly/contracts/team';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { PageHeader } from '@dakly/ui/page-header';
import { TableCard } from '@dakly/ui/table';

import { useMembers } from '../api/members';
import { useRoleOptions } from '../api/roles';
import { memberFilterParams, parseMemberFilters, type MemberFilters } from '../member-filters';
import { InviteForm } from './invite-form';
import { MemberSeatsCard, MembersScreen } from './members-screen';
import { RoleForm } from './role-form';
import { RolesScreen } from './roles-screen';
import { SessionDialog } from '@/components/session-dialog';
import { StorePage } from '@/components/store-page';
import { UrlLink } from '@/components/url-link';
import { useSessionContext } from '@/lib/session-context';
import { changeUrl, useUrlQuery } from '@/lib/use-url-query';

type TeamScreenProps = { tab: 'members' | 'roles'; cursor?: string; filters: MemberFilters };

type TeamAction = 'invite' | 'role';

type TeamScreenInput = TeamScreenProps & { inviteChannel: 'phone' | 'email' };

export function TeamScreen(props: TeamScreenInput) {
  return (
    <StorePage permission="canViewTeam">
      <TeamContent {...props} />
    </StorePage>
  );
}

function TeamContent({ inviteChannel, ...initial }: TeamScreenInput) {
  const [dialog, setDialog] = useState<TeamAction>();
  const store = useSessionContext().data?.currentStore;
  const seats = useMembers().data?.seats;
  const roleOptions = useRoleOptions();
  const { tab, cursor, filters } = useUrlQuery(initial, parseTeamQuery);
  function updateFilters(next: MemberFilters) {
    const params = memberFilterParams(next);
    if (cursor && filters.role === next.role && filters.status === next.status)
      params.set('cursor', cursor);
    changeUrl(`/team?${params}`, 'replace');
  }

  return (
    <main className="mx-auto w-full max-w-7xl space-y-4 px-4 py-6 md:px-8 lg:px-12">
      <PageHeader
        title="Team and permissions"
        description="Invite people to help run your store, and choose what each of them can see and do."
        actions={
          store?.canEditTeam ? (
            <TeamActions hasSeat={hasAvailableSeat(seats)} onAction={setDialog} />
          ) : undefined
        }
      />
      {seats ? <MemberSeatsCard seats={seats} /> : null}
      <TableCard>
        <TeamTabs
          tab={tab}
          memberCount={seats?.used}
          roleCount={countRoles(roleOptions.data?.pages)}
          canTransferOwnership={store?.canTransferOwnership}
        />
        {tab === 'roles' ? (
          <RolesScreen cursor={cursor} />
        ) : (
          <MembersScreen
            cursor={cursor}
            showSeats={false}
            filters={filters}
            onChangeFilters={updateFilters}
            roleOptions={roleOptions}
          />
        )}
      </TableCard>
      <TeamDialog
        action={dialog}
        inviteChannel={inviteChannel}
        onClose={() => setDialog(undefined)}
      />
    </main>
  );
}

function parseTeamQuery(raw: Record<string, string>) {
  const parsed = memberListQuerySchema.safeParse({ cursor: raw.cursor });
  return parsed.success
    ? {
        tab: raw.tab === 'roles' ? ('roles' as const) : ('members' as const),
        cursor: parsed.data.cursor,
        filters: parseMemberFilters(raw),
      }
    : undefined;
}

function TeamActions({
  hasSeat,
  onAction,
}: {
  hasSeat: boolean;
  onAction: (value: TeamAction) => void;
}) {
  return (
    <>
      <Button variant="secondary" onClick={() => onAction('role')}>
        <Shield size={16} aria-hidden="true" />
        Create role
      </Button>
      <Button disabled={!hasSeat} onClick={() => onAction('invite')}>
        <UserPlus size={16} aria-hidden="true" />
        Invite member
      </Button>
    </>
  );
}

function TeamDialog({
  action,
  inviteChannel,
  onClose,
}: {
  action?: TeamAction;
  inviteChannel: TeamScreenInput['inviteChannel'];
  onClose: () => void;
}) {
  if (!action) return null;
  return (
    <SessionDialog
      open
      title={action === 'invite' ? 'Invite a team member' : 'Create a custom role'}
      onClose={onClose}
    >
      {action === 'invite' ? (
        <InviteForm defaultChannel={inviteChannel} onDone={onClose} />
      ) : (
        <RoleForm onDone={onClose} />
      )}
    </SessionDialog>
  );
}

function TeamTabs({
  tab,
  memberCount,
  roleCount,
  canTransferOwnership,
}: {
  tab: TeamScreenProps['tab'];
  memberCount?: number;
  roleCount?: number;
  canTransferOwnership?: boolean;
}) {
  return (
    <nav aria-label="Team sections" className="flex flex-wrap gap-x-4 border-b border-border px-3">
      {(['members', 'roles'] as const).map((item) => (
        <UrlLink
          key={item}
          href={`/team?tab=${item}`}
          aria-current={tab === item ? 'page' : undefined}
          id={tab === item ? 'team-active-section' : undefined}
          className={cn(
            '-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-1 text-sm font-medium transition-colors',
            tab === item
              ? 'border-action font-semibold text-action-hover'
              : 'border-transparent text-text-muted hover:text-text',
          )}
        >
          {item === 'members' ? 'Members' : 'Roles'}
          {(item === 'members' ? memberCount : roleCount) !== undefined ? (
            <Badge variant="neutral" aria-hidden="true">
              {item === 'members' ? memberCount : roleCount}
            </Badge>
          ) : null}
        </UrlLink>
      ))}
      {canTransferOwnership ? (
        <Link
          href="/team/ownership"
          className="-mb-px inline-flex min-h-11 items-center border-b-2 border-transparent px-1 text-sm font-medium text-text-muted hover:text-text"
        >
          Ownership transfer
        </Link>
      ) : null}
    </nav>
  );
}

function hasAvailableSeat(seats?: MemberListResponse['seats']) {
  return Boolean(seats && seats.used < seats.limit);
}

function countRoles(pages?: RoleListResponse[]) {
  if (!pages || pages.at(-1)?.nextCursor) return undefined;
  const builtIn = pages[0]?.builtInRoles.length ?? 0;
  return pages.reduce((count, page) => count + page.items.length, builtIn);
}
