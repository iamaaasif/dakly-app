'use client';
import { RefreshCw, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { ApiError } from '@dakly/ui/api-client';
import { Button } from '@dakly/ui/button';

import { useContentCredits } from '../api/get-credits';
import { useWriteContent } from '../api/write-content';
import type { ContentStudioView } from '../content-studio-view';
import { CreditsNote } from './credits-note';
import { requestOf, type GenerateInput, type GenerateValues } from './generate-form-types';
import { KindPicker } from './kind-picker';
import { ProductField } from './product-field';
import { StyleFields } from './style-fields';
import { NotesField, TopicFields } from './topic-fields';
import { WeeklyPlanCard } from './weekly-plan-card';
import { writeResolver } from './write-resolver';
import { WrittenOptions } from './written-options';

function submitLabel(written: boolean, failed: boolean): string {
  if (failed) return 'Try again';
  return written ? 'Write 3 new options' : 'Write 3 options';
}

const writingDefaults: GenerateValues = {
  operation: 'generate',
  kind: 'facebook_post',
  tone: 'friendly',
  language: 'bn',
  length: 'medium',
  hashtags: true,
  orderLine: true,
  idea: 'New arrival',
  notes: '',
};

const welcomeDefaults: GenerateValues = {
  ...writingDefaults,
  kind: 'whatsapp',
  length: 'short',
  hashtags: false,
  orderLine: false,
  idea: null,
  notes: 'Write a short welcome message for new customers.',
};

export function CreateTab({ starter }: Pick<ContentStudioView, 'starter'>) {
  const form = useForm<GenerateValues>({
    resolver: writeResolver,
    defaultValues: starter === 'welcome' ? welcomeDefaults : writingDefaults,
  });
  const [asked, setAsked] = useState<GenerateInput | null>(null);
  const write = useWriteContent();
  const credits = useContentCredits();
  const writeBlocked = credits.isSuccess && credits.data.canWriteThreeOptions === false;
  const { errors } = form.formState;
  const isProduct = form.watch('kind') === 'product_description';
  const problem = errors.productId?.message ?? errors.notes?.message ?? write.error?.message;
  const submit = form.handleSubmit((values) => {
    if (writeBlocked) return;
    const input = requestOf(values);
    setAsked(input);
    write.mutate(input);
  });
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,7fr)]">
      <form
        onSubmit={submit}
        noValidate
        className="space-y-5 rounded-lg border border-border bg-surface p-4 md:p-5"
      >
        <KindPicker form={form} />
        {!isProduct && <TopicFields form={form} />}
        <ProductField form={form} required={isProduct} />
        {!isProduct && <NotesField form={form} />}
        <StyleFields form={form} />
        <WriteControls {...{ write, credits, problem, writeBlocked }} />
      </form>
      <div className="space-y-6">
        <WrittenOptions result={write.data} asked={asked} form={form} />
        <WeeklyPlanCard form={form} />
      </div>
    </div>
  );
}

type WriteControlsProps = {
  write: ReturnType<typeof useWriteContent>;
  credits: ReturnType<typeof useContentCredits>;
  problem?: string;
  writeBlocked: boolean;
};

function WriteControls({ write, credits, problem, writeBlocked }: WriteControlsProps) {
  const creditRejected =
    write.error instanceof ApiError && write.error.code === 'CONTENT_CREDITS_UNAVAILABLE';
  async function checkCredits() {
    const result = await credits.refetch();
    if (creditRejected && result.isSuccess && result.data.canWriteThreeOptions === true)
      write.reset();
  }
  return (
    <>
      {problem && (
        <p role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
      {writeBlocked && !creditRejected && (
        <p role="status" className="text-sm text-text-muted">
          There are not enough AI credits to write 3 options.
        </p>
      )}
      <Button type="submit" loading={write.isPending} disabled={writeBlocked} className="w-full">
        {write.data ? (
          <RefreshCw aria-hidden="true" size={16} strokeWidth={1.75} />
        ) : (
          <Sparkles aria-hidden="true" size={16} strokeWidth={1.75} />
        )}
        {submitLabel(Boolean(write.data), write.isError)}
      </Button>
      <CreditsNote
        credits={credits.data}
        creditLimit={writeBlocked || creditRejected}
        onCheck={writeBlocked ? () => void checkCredits() : undefined}
        checking={credits.isFetching}
      />
    </>
  );
}
