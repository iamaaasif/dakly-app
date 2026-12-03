import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { changePasswordSchema, type ChangePasswordInput } from '@dakly/contracts/auth';
import type { AccountProfile } from '@dakly/contracts/sessions';
import { Button } from '@dakly/ui/button';

import { useChangePassword } from '../api/change-password';
import { usePasswordProof } from '../api/password-proof';
import { securityFormError } from '../security-form-error';
import { ProofFields } from './proof-fields';
import { FormField } from '@/components/form-field';
import { smsAvailable } from '@/lib/messaging-channels';

export function PasswordForm({ profile, onDone }: { profile: AccountProfile; onDone: () => void }) {
  const [password, setPassword] = useState(profile.hasPassword);
  const form = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    shouldUnregister: true,
  });
  const change = useChangePassword();
  const proof = usePasswordProof();
  const canUseCode = smsAvailable || profile.isEmailVerified;
  const proofName = password ? 'currentPassword' : 'proofCode';
  return (
    <form
      method="post"
      className="space-y-4"
      onSubmit={form.handleSubmit(async (input) => {
        try {
          await change.mutateAsync(input);
          form.reset();
          onDone();
        } catch (error) {
          securityFormError(error, form.setError, proofName);
        } finally {
          change.reset();
        }
      })}
    >
      <ProofFields
        password={password}
        canUsePassword={profile.hasPassword}
        canUseCode={canUseCode}
        onMethod={setPassword}
        field={form.register(proofName)}
        error={form.getFieldState(proofName, form.formState).error}
        sending={proof.isPending}
        sent={proof.isSuccess}
        onSend={() =>
          void proof
            .mutateAsync()
            .catch((error) => securityFormError(error, form.setError, proofName))
        }
      />
      <FormField
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="Use at least 8 characters including a number."
        field={form.register('password')}
        error={form.formState.errors.password}
      />
      {form.formState.errors.root ? <p role="alert">{form.formState.errors.root.message}</p> : null}
      <Button
        type="submit"
        disabled={!profile.hasPassword && !canUseCode}
        loading={change.isPending}
      >
        Save password
      </Button>
    </form>
  );
}
