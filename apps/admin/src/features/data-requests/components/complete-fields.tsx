import { Controller, type UseFormReturn } from 'react-hook-form';

import type { CompleteDataRequestInput } from '@dakly/contracts/data-requests';
import { Checkbox } from '@dakly/ui/checkbox';
import { Input } from '@dakly/ui/input';

type Props = { requestId: string; form: UseFormReturn<CompleteDataRequestInput> };

export function CompleteFields({ requestId, form }: Props) {
  const id = (name: string) => `${requestId}-${name}`;
  return (
    <>
      <label htmlFor={id('identity')}>What you checked to confirm who asked</label>
      <Input id={id('identity')} {...form.register('identityEvidence')} />
      <label htmlFor={id('retention')}>Data kept by law (optional)</label>
      <Input id={id('retention')} {...form.register('retentionException')} />
      <label htmlFor={id('proof')}>Proof of completion</label>
      <Input id={id('proof')} {...form.register('completionProof')} />
      <label htmlFor={id('reason')}>Reason (at least 10 characters)</label>
      <Input id={id('reason')} {...form.register('reason')} />
    </>
  );
}

export function ConfirmEffect({
  form,
  text,
}: {
  form: UseFormReturn<CompleteDataRequestInput>;
  text: string;
}) {
  return (
    <Controller
      control={form.control}
      name="confirmed"
      render={({ field }) => (
        <label className="flex items-start gap-2">
          <Checkbox
            checked={field.value === true}
            onCheckedChange={(checked) => field.onChange(checked === true ? true : undefined)}
          />
          <span>{text}</span>
        </label>
      )}
    />
  );
}
