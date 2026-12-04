'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FormProvider, useForm } from 'react-hook-form';

import { staffRoles } from '@dakly/contracts/admin';
import {
  changeStaffRoleSchema,
  disableStaffAccountSchema,
  type ChangeStaffRole,
  type DisableStaffAccount,
} from '@dakly/contracts/staff-lifecycle';
import type { StaffRosterEntry } from '@dakly/contracts/staff-roster';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Textarea } from '@dakly/ui/textarea';

import { adminApi } from '@/lib/api-client';

type Action = 'disable' | 'role';

export function StaffAccountActions({ staff }: { staff: StaffRosterEntry }) {
  const [action, setAction] = useState<Action>();
  const [notice, setNotice] = useState('');
  if (staff.status === 'disabled') return null;
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setAction('role')}>
          Change role
        </Button>
        <Button variant="secondary" onClick={() => setAction('disable')}>
          Disable account
        </Button>
      </div>
      <p className={notice ? 'text-sm text-success' : 'sr-only'} role="status">
        {notice}
      </p>
      {action ? (
        <StaffActionDialog
          key={action}
          staff={staff}
          action={action}
          onClose={() => setAction(undefined)}
          onSaved={(message) => {
            setAction(undefined);
            setNotice(message);
          }}
        />
      ) : null}
    </>
  );
}

function StaffActionDialog({
  staff,
  action,
  onClose,
  onSaved,
}: {
  staff: StaffRosterEntry;
  action: Action;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const queryClient = useQueryClient();
  const edit = useMutation({
    mutationFn: (input: DisableStaffAccount | ChangeStaffRole) =>
      adminApi<void>(`staff/${staff.id}/${action}`, input),
    onSuccess: () => {
      onSaved(action === 'role' ? 'Staff role updated.' : 'Staff account disabled.');
      void queryClient.invalidateQueries({ queryKey: ['staff-roster'] });
    },
  });
  const title = action === 'role' ? 'Change staff role' : 'Disable staff account';
  return (
    <Dialog
      open
      title={title}
      subtitle={staff.name}
      onClose={onClose}
      closeDisabled={edit.isPending}
    >
      {action === 'role' ? (
        <RoleForm role={staff.role} onSubmit={edit.mutate} busy={edit.isPending} />
      ) : (
        <DisableForm onSubmit={edit.mutate} busy={edit.isPending} />
      )}
      {edit.error ? (
        <p role="alert" className="mt-2 text-danger">
          {edit.error.message}
        </p>
      ) : null}
    </Dialog>
  );
}

function RoleForm({
  role,
  onSubmit,
  busy,
}: {
  role: StaffRosterEntry['role'];
  onSubmit: (input: ChangeStaffRole) => void;
  busy: boolean;
}) {
  const form = useForm<ChangeStaffRole>({
    resolver: zodResolver(changeStaffRoleSchema),
    defaultValues: { expectedRole: role, role, reason: '' },
  });
  return (
    <FormProvider {...form}>
      <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
        <FormField name="role" label="New role">
          {(control) => (
            <select
              {...control}
              {...form.register('role')}
              disabled={busy}
              className="min-h-10 w-full rounded-md border border-input-border bg-surface px-3 py-2"
            >
              {staffRoles.map((choice) => (
                <option key={choice} value={choice}>
                  {choice.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <FormField name="reason" label="Reason for the audit log">
          {(control) => <Textarea {...control} {...form.register('reason')} disabled={busy} />}
        </FormField>
        <Button type="submit" loading={busy}>
          Save role
        </Button>
      </form>
    </FormProvider>
  );
}

function DisableForm({
  onSubmit,
  busy,
}: {
  onSubmit: (input: DisableStaffAccount) => void;
  busy: boolean;
}) {
  const form = useForm<DisableStaffAccount>({ resolver: zodResolver(disableStaffAccountSchema) });
  return (
    <FormProvider {...form}>
      <form className="space-y-4" onSubmit={form.handleSubmit(onSubmit)}>
        <p>This ends the staff member’s sessions and support access immediately.</p>
        <FormField name="reason" label="Reason for the audit log">
          {(control) => <Textarea {...control} {...form.register('reason')} disabled={busy} />}
        </FormField>
        <Button type="submit" variant="danger" loading={busy}>
          Disable staff account
        </Button>
      </form>
    </FormProvider>
  );
}
