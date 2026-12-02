import { EllipsisVertical } from 'lucide-react';
import type { Ref } from 'react';

import type { RoleResponse } from '@dakly/contracts/team';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@dakly/ui/dropdown-menu';
import { TableCell, TableRow } from '@dakly/ui/table';

import { useRemoveRole } from '../api/remove-role';
import { useTeamRowDialog } from '../hooks/use-team-row-dialog';
import { PermissionSummary } from './permission-summary';
import { RoleForm } from './role-form';
import { TeamError } from './team-error';
import { SessionDialog as Dialog } from '@/components/session-dialog';

export function RoleCard({ role, canEdit }: { role: RoleResponse; canEdit: boolean }) {
  const { action, setAction, trigger } = useTeamRowDialog<'edit' | 'delete'>();
  const remove = useRemoveRole(role.id);
  return (
    <TableRow className="grid gap-2 p-4 lg:table-row lg:p-0">
      <TableCell className="p-0 align-top lg:p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold break-words">{role.name}</h3>
          <Badge variant="warning">Custom</Badge>
        </div>
      </TableCell>
      <TableCell className="p-0 align-top lg:p-3">
        <PermissionSummary permissions={role.permissions} />
      </TableCell>
      <TableCell className="p-0 text-right align-top lg:p-3 lg:pr-4">
        {canEdit ? (
          <RoleMenu
            name={role.name}
            dialogOpen={Boolean(action)}
            onAction={setAction}
            trigger={trigger}
          />
        ) : null}
        {action === 'edit' ? (
          <Dialog open title={`Edit ${role.name}`} onClose={() => setAction(null)}>
            <RoleForm role={role} onDone={() => setAction(null)} />
          </Dialog>
        ) : null}
        {action === 'delete' ? (
          <Dialog open title={`Delete ${role.name}?`} onClose={() => setAction(null)}>
            <p className="mb-4 text-sm text-text-muted">
              Roles still referenced by any membership cannot be deleted.
            </p>
            <TeamError message={remove.error?.message} />
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="secondary" onClick={() => setAction(null)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={remove.isPending}
                onClick={() => remove.mutate(undefined, { onSuccess: () => setAction(null) })}
              >
                Delete role
              </Button>
            </div>
          </Dialog>
        ) : null}
      </TableCell>
    </TableRow>
  );
}

function RoleMenu({
  name,
  dialogOpen,
  onAction,
  trigger,
}: {
  name: string;
  dialogOpen: boolean;
  onAction: (action: 'edit' | 'delete') => void;
  trigger: Ref<HTMLButtonElement>;
}) {
  return (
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
          if (dialogOpen) event.preventDefault();
        }}
      >
        <DropdownMenuItem onSelect={() => onAction('edit')}>Edit role</DropdownMenuItem>
        <DropdownMenuItem className="text-danger" onSelect={() => onAction('delete')}>
          Delete role
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
