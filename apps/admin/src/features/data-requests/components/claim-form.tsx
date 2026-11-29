'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';

import {
  dataRequestReasonSchema,
  type DataRequestReasonInput,
} from '@dakly/contracts/data-requests';
import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';

import { useRequestStep } from '../api/data-requests';

export function ClaimForm({ requestId }: { requestId: string }) {
  const claim = useRequestStep(requestId, 'claim');
  const form = useForm<DataRequestReasonInput>({
    resolver: zodResolver(dataRequestReasonSchema),
    defaultValues: { reason: '' },
  });
  return (
    <form className="space-y-3" onSubmit={form.handleSubmit((values) => claim.mutate(values))}>
      <label htmlFor={`${requestId}-claim-reason`}>
        Reason for taking it (at least 10 characters)
      </label>
      <Input id={`${requestId}-claim-reason`} {...form.register('reason')} />
      {form.formState.errors.reason ? (
        <p role="alert" className="text-danger">
          Give a reason of at least 10 characters.
        </p>
      ) : null}
      <Button type="submit" loading={claim.isPending}>
        Claim this request
      </Button>
      {claim.error ? (
        <p role="alert" className="text-danger">
          {claim.error.message}
        </p>
      ) : null}
    </form>
  );
}
