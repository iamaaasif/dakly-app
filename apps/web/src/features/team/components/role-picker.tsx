import { useId } from 'react';
import type { FieldError } from 'react-hook-form';

import type { MemberRoleInput, RoleListResponse } from '@dakly/contracts/team';
import { Button } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { QueryError } from '@dakly/ui/query-error';

import { useRoleOptions } from '../api/roles';
import { builtInRoleDescriptions, roleLabels } from '../role-label';
import { RoleOptions } from './role-options';

type RolePickerProps = {
  value: MemberRoleInput;
  onChange: (value: MemberRoleInput) => void;
  error?: FieldError;
  presentation?: 'select' | 'cards';
};
export function RolePicker({ value, onChange, error, presentation = 'select' }: RolePickerProps) {
  const fieldId = useId();
  const errorId = error ? `${fieldId}-error` : undefined;
  const roles = useRoleOptions();
  if (roles.isPending) return <p role="status">Loading roles…</p>;
  if (roles.error)
    return (
      <QueryError
        message={roles.error.message}
        onRetry={() => void roles.refetch()}
        retryLabel="Retry roles"
      />
    );
  const builtInRoles = roles.data.pages[0]?.builtInRoles ?? [];
  const customRoles = roles.data.pages.flatMap((page) => page.items);
  return (
    <div className="space-y-2">
      {presentation === 'cards' ? (
        <RoleOptionCards
          builtInRoles={builtInRoles}
          customRoles={customRoles}
          selection={value}
          onChange={onChange}
          name={fieldId}
          errorId={errorId}
        />
      ) : (
        <RoleOptionSelect
          fieldId={fieldId}
          errorId={errorId}
          value={value}
          onChange={onChange}
          builtInRoles={builtInRoles}
          customRoles={customRoles}
        />
      )}
      {error ? (
        <p id={errorId} role="alert" className="text-danger">
          {error.message}
        </p>
      ) : null}
      {roles.hasNextPage ? (
        <Button
          variant="secondary"
          loading={roles.isFetchingNextPage}
          onClick={() => void roles.fetchNextPage()}
        >
          Load more roles
        </Button>
      ) : null}
      <p className="text-sm text-text-muted">
        You can grant only permissions you currently have. Ownership changes through a transfer.
      </p>
    </div>
  );
}

function RoleOptionCards({
  builtInRoles,
  customRoles,
  selection,
  onChange,
  name,
  errorId,
}: {
  builtInRoles: RoleListResponse['builtInRoles'];
  customRoles: RoleListResponse['items'];
  selection: MemberRoleInput;
  onChange: (value: MemberRoleInput) => void;
  name: string;
  errorId?: string;
}) {
  const options = [
    ...builtInRoles
      .filter(({ builtInRole }) => builtInRole !== 'owner')
      .map(({ builtInRole }) => ({
        id: builtInRole,
        title: roleLabels[builtInRole],
        description: builtInRoleDescriptions[builtInRole],
        value: { builtInRole },
      })),
    ...customRoles.map(({ id, name: title }) => ({
      id,
      title,
      description: undefined,
      value: { roleId: id },
    })),
  ];
  return (
    <fieldset className="space-y-2" aria-describedby={errorId} aria-invalid={Boolean(errorId)}>
      <legend className="mb-2 font-medium">Role</legend>
      {options.map(({ id, title, description, value }) => {
        const checked = (selection.builtInRole ?? selection.roleId) === id;
        return (
          <RoleRadio
            key={id}
            {...{ title, description, name, checked }}
            onChoose={() => onChange(value)}
          />
        );
      })}
    </fieldset>
  );
}

function RoleOptionSelect({
  fieldId,
  errorId,
  value,
  onChange,
  builtInRoles,
  customRoles,
}: {
  fieldId: string;
  errorId?: string;
  value: MemberRoleInput;
  onChange: (value: MemberRoleInput) => void;
  builtInRoles: RoleListResponse['builtInRoles'];
  customRoles: RoleListResponse['items'];
}) {
  return (
    <div className="space-y-2">
      <label htmlFor={fieldId} className="block font-medium">
        Role
      </label>
      <select
        id={fieldId}
        aria-invalid={Boolean(errorId)}
        aria-describedby={errorId}
        className="min-h-10 w-full rounded-md border border-input-border bg-surface px-3"
        value={value.builtInRole ?? value.roleId ?? ''}
        onChange={(event) => {
          const builtIn = builtInRoles.find((role) => role.builtInRole === event.target.value);
          onChange(builtIn ? { builtInRole: builtIn.builtInRole } : { roleId: event.target.value });
        }}
      >
        <RoleOptions
          builtInRoles={builtInRoles}
          customRoles={customRoles}
          currentRoleId={value.roleId}
        />
      </select>
    </div>
  );
}

function RoleRadio({
  title,
  description,
  name,
  checked,
  onChoose,
}: {
  title: string;
  description?: string;
  name: string;
  checked: boolean;
  onChoose: () => void;
}) {
  return (
    <label
      className={cn(
        'flex min-h-11 cursor-pointer items-start gap-3 rounded-md border px-3 py-2',
        checked ? 'border-action bg-primary-soft' : 'border-border hover:bg-surface-muted',
      )}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChoose}
        className="mt-1 size-4 shrink-0 accent-action"
      />
      <span className="min-w-0">
        <span className="block font-semibold break-words">{title}</span>
        {description ? <span className="block text-sm text-text-muted">{description}</span> : null}
      </span>
    </label>
  );
}
