'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, FormProvider, useForm, useFormContext } from 'react-hook-form';

import {
  changeStoreSuspensionSchema,
  type ChangeStoreSuspensionInput,
} from '@dakly/contracts/admin-shops';
import { changeKillSwitchSchema } from '@dakly/contracts/kill-switches';
import { ApiError } from '@dakly/ui/api-client';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Textarea } from '@dakly/ui/textarea';

import { useChangeStoreSuspension } from '../api/change-store-suspension';
import { describeDangerAction, type ShopDangerAction } from './shop-danger-action';
import { useChangeKillSwitch } from '@/lib/kill-switches';

const pauseConfirmationSchema = changeKillSwitchSchema.omit({ paused: true });

type ConfirmShopDangerActionProps = {
  storeId: string;
  shopName: string;
  action: ShopDangerAction;
  onClose: () => void;
};

export function ConfirmShopDangerAction({
  storeId,
  shopName,
  action,
  onClose,
}: ConfirmShopDangerActionProps) {
  const suspension = useChangeStoreSuspension(storeId);
  const pause = useChangeKillSwitch();
  const mutation = action.kind === 'suspension' ? suspension : pause;
  const conflict = mutation.error instanceof ApiError && mutation.error.status === 409;
  const { label, effect, variant } = describeDangerAction(action);
  const form = useForm<ChangeStoreSuspensionInput>({
    resolver: zodResolver(
      action.kind === 'suspension' ? changeStoreSuspensionSchema : pauseConfirmationSchema,
    ),
    defaultValues: { reason: '' },
  });

  function save(input: ChangeStoreSuspensionInput) {
    if (action.kind === 'suspension') {
      suspension.mutate({ action: action.action, input }, { onSuccess: onClose });
    } else {
      const { feature, paused } = action;
      pause.mutate({ feature, storeId, change: { ...input, paused } }, { onSuccess: onClose });
    }
  }

  return (
    <Dialog
      title={`${label} for ${shopName}?`}
      open
      onClose={onClose}
      closeDisabled={mutation.isPending}
    >
      <FormProvider {...form}>
        <form className="space-y-4" method="post" onSubmit={form.handleSubmit(save)}>
          <p>{effect}</p>
          <ReasonField disabled={mutation.isPending} />
          <Confirmation disabled={mutation.isPending} />
          <ChangeError error={mutation.error} conflict={conflict} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={mutation.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={variant}
              loading={mutation.isPending}
              disabled={conflict}
            >
              {label}
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}

function Confirmation({ disabled }: { disabled: boolean }) {
  return (
    <FormField name="confirmed" label="I confirm this change" hideLabel>
      {(control) => (
        <Controller<ChangeStoreSuspensionInput>
          name="confirmed"
          render={({ field }) => (
            <label className="flex min-h-10 cursor-pointer items-center gap-3">
              <Checkbox
                {...control}
                ref={field.ref}
                checked={field.value === true}
                onBlur={field.onBlur}
                onCheckedChange={(checked) => field.onChange(checked === true ? true : undefined)}
                disabled={disabled}
              />
              <span aria-hidden="true">I confirm this change</span>
            </label>
          )}
        />
      )}
    </FormField>
  );
}

function ReasonField({ disabled }: { disabled: boolean }) {
  const { register } = useFormContext<ChangeStoreSuspensionInput>();
  return (
    <FormField
      name="reason"
      label="Reason"
      hint="Enter 10 to 1000 characters for the staff audit log."
    >
      {(control) => <Textarea {...control} {...register('reason')} disabled={disabled} />}
    </FormField>
  );
}

function ChangeError({ error, conflict }: { error: Error | null; conflict: boolean }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-danger">
      {error.message}
      {conflict ? ' Close this dialog and review the current status.' : null}
    </p>
  );
}
