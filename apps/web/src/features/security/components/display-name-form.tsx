import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';

import {
  changeAccountProfileSchema,
  type AccountProfile,
  type ChangeAccountProfileInput,
} from '@dakly/contracts/sessions';
import { Button } from '@dakly/ui/button';

import { useAccountMutation } from '../hooks/use-account-mutation';
import { FormField } from '@/components/form-field';
import { formError } from '@/lib/form-error';

export function DisplayNameForm({
  profile,
  onDone,
}: {
  profile: AccountProfile;
  onDone: () => void;
}) {
  const form = useForm<ChangeAccountProfileInput>({
    resolver: zodResolver(changeAccountProfileSchema),
    defaultValues: { name: profile.name },
  });
  const change = useAccountMutation<ChangeAccountProfileInput, AccountProfile>((request, body) =>
    request<AccountProfile>('/me', { method: 'PATCH', body }),
  );

  return (
    <form
      method="post"
      className="space-y-4"
      onSubmit={form.handleSubmit(async (input) => {
        try {
          await change.mutateAsync(input);
          onDone();
        } catch (error) {
          formError(error, form.setError);
        }
      })}
    >
      <FormField
        label="Display name"
        autoComplete="name"
        maxLength={120}
        disabled={change.isPending}
        field={form.register('name')}
        error={form.formState.errors.name}
      />
      {form.formState.errors.root ? (
        <p role="alert" className="text-danger">
          {form.formState.errors.root.message}
        </p>
      ) : null}
      <Button type="submit" loading={change.isPending} disabled={!form.formState.isDirty}>
        Save name
      </Button>
    </form>
  );
}
