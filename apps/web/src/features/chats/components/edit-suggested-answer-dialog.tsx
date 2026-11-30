import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';

import type { AnswerSuggestionItem } from '@dakly/contracts/ai-answer-suggestions';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';

import { useApproveSuggestedAnswer } from '../api/suggested-answers';
import { AnswerFields, answerSchema, splitKeywords } from './knowledge-answer-fields';
import { formError } from '@/lib/form-error';

// Starts from the draft, so the owner fixes the words instead of typing the answer again.
export function EditSuggestedAnswerDialog({
  item,
  onDone,
}: {
  item: AnswerSuggestionItem;
  onDone: () => void;
}) {
  const form = useForm({
    resolver: zodResolver(answerSchema),
    defaultValues: {
      question: item.question,
      answer: item.answer,
      keywords: item.keywords.join(', '),
    },
  });
  const approve = useApproveSuggestedAnswer();
  const submit = form.handleSubmit(async (values) => {
    try {
      await approve.mutateAsync({
        id: item.id,
        question: values.question,
        answer: values.answer,
        keywords: splitKeywords(values.keywords),
      });
      onDone();
    } catch (error) {
      formError(error, form.setError);
    }
  });
  return (
    <Dialog title="Edit and approve" open closeDisabled={approve.isPending} onClose={onDone}>
      <FormProvider {...form}>
        <form onSubmit={submit} aria-label="Edit and approve" className="space-y-3">
          <p className="text-text-muted">
            Dakly saves this in Knowledge and uses it the next time a customer asks.
          </p>
          <AnswerFields />
          {form.formState.errors.root ? (
            <p role="alert" className="text-sm text-danger">
              {form.formState.errors.root.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="secondary" onClick={onDone} disabled={approve.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={approve.isPending}>
              Approve and teach Dakly
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}
