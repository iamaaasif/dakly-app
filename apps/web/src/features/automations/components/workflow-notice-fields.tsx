import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';

import { actionSettingsSchema } from '@dakly/contracts/automations/graph';
import { FormField } from '@dakly/ui/form-field';
import { Textarea } from '@dakly/ui/textarea';

export function WorkflowNoticeFields({
  text,
  onChange,
}: {
  text: string;
  onChange: (text: string) => void;
}) {
  const form = useForm({
    mode: 'onChange',
    resolver: zodResolver(actionSettingsSchema, {
      error: () => 'Enter a message of 1 to 500 characters.',
    }),
    defaultValues: { action: 'notify_team' as const, text },
  });
  return (
    <FormProvider {...form}>
      <FormField name="text" label="Notification message">
        {(control) => (
          <Textarea
            {...control}
            {...form.register('text', { onChange: (event) => onChange(event.target.value) })}
          />
        )}
      </FormField>
    </FormProvider>
  );
}
