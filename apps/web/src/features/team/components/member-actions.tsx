import { EllipsisVertical } from 'lucide-react';

import type { MemberResponse } from '@dakly/contracts/team';
import { Button } from '@dakly/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dakly/ui/dropdown-menu';

import { useRemoveMember } from '../api/remove-member';
import { useResendInvite } from '../api/resend-invite';
import { useTeamRowDialog } from '../hooks/use-team-row-dialog';
import { MemberRoleForm } from './member-role-form';
import { TeamError } from './team-error';
import { SessionDialog as Dialog } from '@/components/session-dialog';
import { smsAvailable } from '@/lib/messaging-channels';

export function MemberActions({ member, name }: { member: MemberResponse; name: string }) {
  const { action, setAction, trigger } = useTeamRowDialog<'role' | 'remove'>();
  const remove = useRemoveMember(member.id);
  const resend = useResendInvite(member.id);
  const removal = member.status === 'invited' ? 'Cancel invitation' : 'Remove member';
  return (
    <div className="space-y-3">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="secondary"
            className="px-2"
            aria-label={`Actions for ${name}`}
          >
            <EllipsisVertical size={16} aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          onCloseAutoFocus={(event) => {
            if (action) event.preventDefault();
          }}
        >
          <DropdownMenuItem onSelect={() => setAction('role')}>Change role</DropdownMenuItem>
          {member.status === 'invited' && (smsAvailable || member.email) ? (
            <DropdownMenuItem disabled={resend.isPending} onSelect={() => resend.mutate()}>
              Resend invitation
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem className="text-danger" onSelect={() => setAction('remove')}>
            {removal}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <TeamError message={resend.error?.message} />
      {action === 'role' ? (
        <Dialog open title={`Change role for ${name}`} onClose={() => setAction(null)}>
          <MemberRoleForm member={member} onDone={() => setAction(null)} />
        </Dialog>
      ) : null}
      {action === 'remove' ? (
        <Dialog open title={`${removal} for ${name}?`} onClose={() => setAction(null)}>
          <p className="mb-4">
            This removes this membership’s access to the shop. Other shops are unaffected.
          </p>
          <TeamError message={remove.error?.message} />
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() => remove.mutate(undefined, { onSuccess: () => setAction(null) })}
          >
            {removal}
          </Button>
        </Dialog>
      ) : null}
    </div>
  );
}
