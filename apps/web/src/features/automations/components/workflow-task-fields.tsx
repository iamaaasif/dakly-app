import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';

import { createFollowUpSchema } from '@dakly/contracts/customer-follow-ups';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

const titleFormSchema = createFollowUpSchema.pick({ title: true });

export function WorkflowTaskFields({
  title,
  onChange,
}: {
  title: string;
  onChange: (title: string) => void;
}) {
  const form = useForm({
    mode: 'onChange',
    resolver: zodResolver(titleFormSchema, {
      error: () => 'Enter a title of 1 to 200 characters.',
    }),
    defaultValues: { title },
  });
  return (
    <FormProvider {...form}>
      <FormField name="title" label="Task title">
        {(control) => (
          <Input
            {...control}
            {...form.register('title', { onChange: (event) => onChange(event.target.value) })}
          />
        )}
      </FormField>
    </FormProvider>
  );
}
