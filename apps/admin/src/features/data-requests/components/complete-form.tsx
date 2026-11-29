'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';

import {
  completeDataRequestSchema,
  type AdminDataRequest,
  type CompleteDataRequestInput,
} from '@dakly/contracts/data-requests';
import { Button } from '@dakly/ui/button';

import { useRequestStep } from '../api/data-requests';
import { CompleteFields, ConfirmEffect } from './complete-fields';

const effects = {
  store_export:
    'Nothing changes automatically. Record how the owner received the export in the proof.',
  store_delete:
    'The store closes now and its data is deleted after 30 days. Support can undo this inside the 30 days.',
  contact_delete: "The customer's chats, notes and contact details are erased for good.",
} as const;

type Props = { request: AdminDataRequest; canComplete: boolean };

export function CompleteForm({ request, canComplete }: Props) {
  const complete = useRequestStep(request.id, 'complete');
  const reject = useRequestStep(request.id, 'reject');
  const form = useForm<CompleteDataRequestInput>({
    resolver: zodResolver(completeDataRequestSchema),
    defaultValues: {
      identityEvidence: '',
      retentionException: '',
      completionProof: '',
      reason: '',
    },
  });
  const rejectWithReason = () => {
    const reason = form.getValues('reason');
    if (reason.trim().length < 10) {
      form.setError('reason', { message: 'Give a reason of at least 10 characters.' });
      return;
    }
    reject.mutate({ reason });
  };
  return (
    <form
      className="space-y-3"
      onSubmit={form.handleSubmit((values) =>
        complete.mutate({ ...values, retentionException: values.retentionException || undefined }),
      )}
    >
      <CompleteFields requestId={request.id} form={form} />
      <ConfirmEffect form={form} text={effects[request.kind]} />
      {Object.keys(form.formState.errors).length > 0 ? (
        <p role="alert" className="text-danger">
          Fill in every field (at least 10 characters each) and confirm the effect.
        </p>
      ) : null}
      <div className="flex gap-2">
        {canComplete ? (
          <Button type="submit" loading={complete.isPending}>
            Complete request
          </Button>
        ) : null}
        <Button
          type="button"
          variant="secondary"
          loading={reject.isPending}
          onClick={rejectWithReason}
        >
          Reject request
        </Button>
      </div>
      {complete.error || reject.error ? (
        <p role="alert" className="text-danger">
          {(complete.error ?? reject.error)?.message}
        </p>
      ) : null}
    </form>
  );
}
