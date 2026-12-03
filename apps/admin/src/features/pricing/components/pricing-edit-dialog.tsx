import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
import { z } from 'zod';

import { updatePlanAiCreditsSchema } from '@dakly/contracts/admin-plans';
import { updateAiCreditPackPriceSchema } from '@dakly/contracts/admin-pricing';
import { poishaToTakaText } from '@dakly/contracts/money';
import { takaInput } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { Textarea } from '@dakly/ui/textarea';

import { useUpdatePricing } from '../api/update-pricing';

export type PricingEdit = { kind: 'plan' | 'pack'; id: string; name: string; value: number };

function editSchema(kind: PricingEdit['kind']) {
  const { reason, confirmed, aiCredits } = updatePlanAiCreditsSchema.shape;
  return z.object({
    value:
      kind === 'pack'
        ? takaInput.pipe(updateAiCreditPackPriceSchema.shape.pricePoisha)
        : z
            .string()
            .regex(/^\d+$/, 'Enter a whole number of credits')
            .transform(Number)
            .pipe(aiCredits),
    reason,
    confirmed,
  });
}

type EditSchema = ReturnType<typeof editSchema>;

export function PricingEditDialog({
  edit,
  onClose,
  onSaved,
}: {
  edit: PricingEdit;
  onClose: () => void;
  onSaved: () => void;
}) {
  const isPack = edit.kind === 'pack';
  const update = useUpdatePricing();
  const form = useForm<z.input<EditSchema>, object, z.output<EditSchema>>({
    resolver: zodResolver(editSchema(edit.kind)),
    defaultValues: {
      value: isPack ? poishaToTakaText(edit.value) : String(edit.value),
      reason: '',
    },
  });
  const submit = form.handleSubmit(({ value, ...confirmation }) =>
    update.mutate(
      isPack
        ? { kind: 'pack', id: edit.id, values: { ...confirmation, pricePoisha: value } }
        : { kind: 'plan', id: edit.id, values: { ...confirmation, aiCredits: value } },
      { onSuccess: onSaved },
    ),
  );

  return (
    <Dialog
      open
      title={isPack ? 'Edit pack price' : 'Edit plan AI credits'}
      subtitle={edit.name}
      onClose={onClose}
      closeDisabled={update.isPending}
      className="max-w-[calc(100%-2rem)] sm:max-w-lg"
    >
      <FormProvider {...form}>
        <form method="post" className="space-y-4" onSubmit={submit}>
          <PricingEditFields isPack={isPack} disabled={update.isPending} />
          {update.error && (
            <p role="alert" className="text-danger">
              {update.error.message}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onClose} disabled={update.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={update.isPending}>
              {isPack ? 'Save pack price' : 'Save plan AI credits'}
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}

function PricingEditFields({ isPack, disabled }: { isPack: boolean; disabled: boolean }) {
  const { register } = useFormContext<z.input<EditSchema>>();
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <FormField name="value" label={isPack ? 'Price in taka' : 'AI credits per billing period'}>
        {(control) => (
          <Input {...control} inputMode={isPack ? 'decimal' : 'numeric'} {...register('value')} />
        )}
      </FormField>
      <FormField
        name="reason"
        label="Reason"
        hint="Enter 10 to 1000 characters for the staff audit log."
      >
        {(control) => <Textarea {...control} rows={3} {...register('reason')} />}
      </FormField>
      <FormField
        name="confirmed"
        label="Confirm change"
        hint={
          isPack
            ? 'New quotes use this price. Quotes already issued keep their price until they expire.'
            : 'This allowance applies to shops on this plan, including during the current billing period.'
        }
      >
        {(control) => (
          <input
            type="checkbox"
            {...control}
            {...register('confirmed')}
            className="size-5 accent-action"
          />
        )}
      </FormField>
    </fieldset>
  );
}
