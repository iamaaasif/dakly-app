import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
import type { z } from 'zod';

import type { UnansweredQuestion } from '@dakly/contracts/ai-unanswered-questions';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Textarea } from '@dakly/ui/textarea';
import { useToast } from '@dakly/ui/toast';

import {
  useAnswerUnansweredQuestion,
  useDismissUnansweredQuestion,
  useUnansweredQuestions,
} from '../api/unanswered-questions';
import { answerSchema, splitKeywords } from './knowledge-answer-fields';
import { formError } from '@/lib/form-error';

const teachSchema = answerSchema.pick({ answer: true, keywords: true });

// Shown above the knowledge list. A failed load hides it: the list below must still work.
export function UnansweredQuestions({ canEdit }: { canEdit: boolean }) {
  const questions = useUnansweredQuestions();
  const dismiss = useDismissUnansweredQuestion();
  const toast = useToast();
  const [teaching, setTeaching] = useState<UnansweredQuestion | null>(null);
  const items = questions.data?.items ?? [];
  if (items.length === 0) return null;
  return (
    <section
      aria-labelledby="unanswered-heading"
      className="mb-4 rounded-lg border border-border bg-surface"
    >
      <div className="border-b border-border px-4 py-3">
        <h2 id="unanswered-heading" className="text-base font-medium">
          Questions Dakly could not answer
        </h2>
        <p className="text-sm text-text-muted">
          Customers asked these and Knowledge had no answer. Write one answer and Dakly uses it for
          the next customer who asks. Questions about price and stock are not listed: they come from
          your products.
        </p>
      </div>
      <ul className="divide-y divide-border">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium break-words">{item.question}</p>
              <p className="text-sm text-text-muted">
                Asked {item.timesAsked} {item.timesAsked === 1 ? 'time' : 'times'}
              </p>
            </div>
            {canEdit ? (
              <div className="flex gap-2">
                <Button variant="secondary" onClick={() => setTeaching(item)}>
                  Write answer
                </Button>
                <Button
                  variant="secondary"
                  loading={dismiss.isPending && dismiss.variables === item.id}
                  onClick={() =>
                    dismiss.mutate(item.id, { onError: (error) => toast(error.message) })
                  }
                >
                  Dismiss
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {teaching ? <TeachDialog item={teaching} onDone={() => setTeaching(null)} /> : null}
    </section>
  );
}

function TeachDialog({ item, onDone }: { item: UnansweredQuestion; onDone: () => void }) {
  const form = useForm({
    resolver: zodResolver(teachSchema),
    defaultValues: { answer: '', keywords: '' },
  });
  const answer = useAnswerUnansweredQuestion();
  const toast = useToast();
  const submit = form.handleSubmit(async (values) => {
    try {
      await answer.mutateAsync({
        id: item.id,
        question: item.question,
        answer: values.answer,
        keywords: splitKeywords(values.keywords),
      });
      toast('Dakly will use this answer.');
      onDone();
    } catch (error) {
      formError(error, form.setError);
    }
  });
  return (
    <Dialog title="Write the answer" open closeDisabled={answer.isPending} onClose={onDone}>
      <FormProvider {...form}>
        <form onSubmit={submit} aria-label="Write the answer" className="space-y-3">
          <p className="rounded-md bg-surface-muted px-3 py-2 break-words">{item.question}</p>
          <TeachFields />
          {form.formState.errors.root ? (
            <p role="alert" className="text-sm text-danger">
              {form.formState.errors.root.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="secondary" onClick={onDone} disabled={answer.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={answer.isPending}>
              Save and teach Dakly
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}

function TeachFields() {
  const { register } = useFormContext<z.infer<typeof teachSchema>>();
  return (
    <>
      <FormField name="answer" label="How should Dakly answer?">
        {(control) => (
          <Textarea
            {...control}
            autoFocus
            rows={6}
            placeholder="Write the answer in your own words"
            {...register('answer')}
          />
        )}
      </FormField>
      <FormField
        name="keywords"
        label="Also use it for these words"
        hint="Optional · separate with commas. Dakly picks words from the question if you leave this empty."
      >
        {(control) => <Textarea {...control} rows={2} {...register('keywords')} />}
      </FormField>
    </>
  );
}
