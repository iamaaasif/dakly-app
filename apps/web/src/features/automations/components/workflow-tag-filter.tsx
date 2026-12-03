import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';

import { automationTagFilterSchema } from '@dakly/contracts/automations/graph';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

type Props = { tag?: string; submitLabel: string; onSubmit: (tag: string) => void };

const tagFormSchema = automationTagFilterSchema.pick({ tag: true });

export function WorkflowTagFilter({ tag = '', submitLabel, onSubmit }: Props) {
  const form = useForm({
    resolver: zodResolver(tagFormSchema, { error: () => 'Enter a tag of 1 to 50 characters.' }),
    defaultValues: { tag },
  });

  return (
    <FormProvider {...form}>
      <form className="space-y-3" onSubmit={form.handleSubmit((values) => onSubmit(values.tag))}>
        <FormField name="tag" label="Tag" hint="Start this workflow when this tag is added.">
          {(control) => <Input {...control} {...form.register('tag')} />}
        </FormField>
        <Button type="submit">{submitLabel}</Button>
      </form>
    </FormProvider>
  );
}
