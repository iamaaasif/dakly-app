import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, FormProvider, useForm, useFormContext } from 'react-hook-form';

import {
  createFollowUpSchema,
  type CreateFollowUp,
  type FollowUpAssignee,
} from '@dakly/contracts/customer-follow-ups';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import { useCreateFollowUp } from '../api/follow-ups';

const noAssignee = 'unassigned';

export function FollowUpForm({
  contactId,
  userId,
  assignees,
  onClose,
}: {
  contactId: string;
  userId: string;
  assignees: FollowUpAssignee[];
  onClose: () => void;
}) {
  const form = useForm<CreateFollowUp>({
    resolver: zodResolver(createFollowUpSchema),
    defaultValues: { title: '', dueAt: '', assigneeUserId: userId },
  });
  const save = useCreateFollowUp(contactId);
  return (
    <FormProvider {...form}>
      <form
        className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2"
        onSubmit={form.handleSubmit((values) => save.mutate(values, { onSuccess: onClose }))}
      >
        <div className="sm:col-span-2">
          <FormField name="title" label="What should we follow up on?">
            {(control) => <Input {...control} {...form.register('title')} maxLength={200} />}
          </FormField>
        </div>
        <FormField name="dueAt" label="Due date and time (Dhaka)">
          {(control) => (
            <Input
              {...control}
              type="datetime-local"
              {...form.register('dueAt', {
                setValueAs: (value: string) => {
                  const date = new Date(`${value}:00+06:00`);
                  return value && Number.isFinite(date.getTime()) ? date.toISOString() : '';
                },
              })}
            />
          )}
        </FormField>
        <AssigneeField assignees={assignees} />
        {save.error ? (
          <p className="text-sm text-danger sm:col-span-2" role="alert">
            {save.error.message}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" loading={save.isPending}>
            Save follow-up
          </Button>
          <Button type="button" variant="secondary" disabled={save.isPending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

function AssigneeField({ assignees }: { assignees: FollowUpAssignee[] }) {
  const form = useFormContext<CreateFollowUp>();
  return (
    <Controller
      name="assigneeUserId"
      control={form.control}
      render={({ field }) => (
        <FormField name={field.name} label="Assignee">
          {(control) => (
            <FollowUpAssigneeSelect
              assignees={assignees}
              value={field.value}
              onChange={field.onChange}
              control={control}
            />
          )}
        </FormField>
      )}
    />
  );
}

type AssigneeSelectProps = {
  assignees: FollowUpAssignee[];
  value: string | null;
  onChange: (value: string | null) => void;
  control: { id?: string; 'aria-label'?: string };
  disabled?: boolean;
};

export function FollowUpAssigneeSelect({
  assignees,
  value,
  onChange,
  control,
  disabled,
}: AssigneeSelectProps) {
  return (
    <Select
      value={value ?? noAssignee}
      onValueChange={(next) => onChange(next === noAssignee ? null : next)}
      disabled={disabled}
    >
      <SelectTrigger {...control}>
        <SelectValue placeholder="Assign to" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={noAssignee}>Unassigned</SelectItem>
        {assignees.map(({ userId, name }) => (
          <SelectItem key={userId} value={userId}>
            {name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
