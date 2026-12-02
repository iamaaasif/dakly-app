import { Lock } from 'lucide-react';

import type { MemberResponse } from '@dakly/contracts/team';
import { Badge } from '@dakly/ui/badge';
import { TableCell, TableRow } from '@dakly/ui/table';

import { roleLabels } from '../role-label';
import { MemberActions } from './member-actions';
import { formatDateTime } from '@/lib/format-date';
import { formatPhone } from '@/lib/format-phone';
import { initialsOf } from '@/lib/initials';

function MemberRoleDisplay({
  member,
  customRoleName,
}: {
  member: MemberResponse;
  customRoleName?: string;
}) {
  if (member.builtInRole === 'owner') {
    return (
      <span className="inline-flex items-center gap-1.5 text-text">
        <Lock className="size-4 text-text-muted" aria-hidden="true" />
        Owner
      </span>
    );
  }
  return (
    <span className="text-text">
      {member.builtInRole ? roleLabels[member.builtInRole] : (customRoleName ?? 'Custom role')}
    </span>
  );
}

function MemberActivity({ member }: { member: MemberResponse }) {
  if (member.lastActiveAt) {
    return <time dateTime={member.lastActiveAt}>{formatDateTime(member.lastActiveAt)}</time>;
  }
  if (member.inviteExpiresAt) {
    return (
      <time dateTime={member.inviteExpiresAt}>
        Expires {formatDateTime(member.inviteExpiresAt)}
      </time>
    );
  }
  return <span>No activity recorded</span>;
}

const statusLabels: Record<MemberResponse['status'], string> = {
  invited: 'Invited',
  active: 'Active',
  removed: 'Removed',
};

function MemberStatusBadge({ status }: { status: MemberResponse['status'] }) {
  const variant = { active: 'success', invited: 'warning', removed: 'neutral' } as const;
  return <Badge variant={variant[status]}>{statusLabels[status]}</Badge>;
}

export function MemberCard({
  member,
  canEdit,
  currentUserId,
  customRoleName,
}: {
  member: MemberResponse;
  canEdit: boolean;
  currentUserId?: string;
  customRoleName?: string;
}) {
  const contact = member.phone ? formatPhone(member.phone) : member.email;
  const name = member.name || contact || 'Invited member';
  const isCurrentUser = Boolean(currentUserId && member.userId === currentUserId);
  const showActions = canEdit && member.builtInRole !== 'owner' && member.status !== 'removed';

  return (
    <TableRow className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 p-4 lg:table-row lg:p-0">
      <TableCell className="col-span-full min-w-0 p-0 lg:p-4">
        <div className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-semibold text-action-hover"
          >
            {initialsOf(name)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2">
              <h3 className="font-semibold break-words text-text">{name}</h3>
              {isCurrentUser ? <Badge variant="neutral">You</Badge> : null}
            </div>
            {contact ? <p className="text-sm break-all text-text-muted">{contact}</p> : null}
          </div>
        </div>
      </TableCell>
      <TableCell className="p-0 font-medium lg:p-3">
        <MemberRoleDisplay member={member} customRoleName={customRoleName} />
      </TableCell>
      <TableCell className="p-0 lg:p-3">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
          <MemberStatusBadge status={member.status} />
          <MemberActivity member={member} />
        </div>
      </TableCell>
      <TableCell className="col-span-full p-0 text-right lg:pr-4">
        {showActions ? <MemberActions member={member} name={name} /> : null}
      </TableCell>
    </TableRow>
  );
}
