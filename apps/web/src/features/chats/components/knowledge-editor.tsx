'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
import { z } from 'zod';

import {
  knowledgeFileBytes,
  knowledgeLinkSchema,
  type KnowledgeCsvImportResponse,
  type KnowledgeItemResponse,
} from '@dakly/contracts/knowledge';
import { Button, buttonVariants } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { QueryError } from '@dakly/ui/query-error';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { Skeleton } from '@dakly/ui/skeleton';
import { useToast } from '@dakly/ui/toast';

import { agentHref } from '../agent-tabs';
import {
  useImportKnowledgeCsv,
  useKnowledgeItem,
  useSaveKnowledgeAnswer,
  useSaveKnowledgeLink,
  useUploadKnowledgeFile,
} from '../api/knowledge-items';
import { AgentChatWidget, useAgentChat } from './agent-chat-widget';
import { AnswerFields, answerSchema, splitKeywords } from './knowledge-answer-fields';
import { KnowledgeFileDrop } from './knowledge-file-drop';
import { formError } from '@/lib/form-error';
import { useSessionContext } from '@/lib/session-context';

const types = ['link', 'answer', 'pdf', 'csv'] as const;
type KnowledgeType = (typeof types)[number];
const typeLabels: Record<KnowledgeType, string> = {
  link: 'Website URL',
  answer: 'Add Manually (Questions & Answer)',
  pdf: 'Upload PDF',
  csv: 'Upload CSV (Add multiple Q&As from .CSV file at once)',
};
const formId = 'knowledge-form';
const megabytes = knowledgeFileBytes / (1024 * 1024);

function EditorBody({ id, type, setType, saving, onSaving }: EditorBodyProps) {
  const canEdit = Boolean(useSessionContext().data?.currentStore?.canEditStoreSettings);
  if (!canEdit)
    return <p className="text-text-muted">Only owners and admins can change Knowledge.</p>;
  if (id) return <EditExisting id={id} onSaving={onSaving} />;
  return (
    <KnowledgeForm
      key={type}
      type={type}
      item={undefined}
      onSaving={onSaving}
      typeSelect={<TypeSelect type={type} onChange={setType} disabled={saving} />}
    />
  );
}

function EditExisting({ id, onSaving }: { id: string; onSaving: (saving: boolean) => void }) {
  const found = useKnowledgeItem(id);
  if (found.isPending) return <Skeleton className="h-96 w-full" />;
  if (found.isError)
    return <QueryError message={found.error.message} onRetry={() => void found.refetch()} />;
  // Files and links have no answer to edit; they are added again or deleted from the table.
  if (found.data.kind !== 'policy')
    return (
      <p role="alert">Only answers can be edited here. Add the file or link again to change it.</p>
    );
  return (
    <KnowledgeForm
      key={found.data.id}
      type="answer"
      item={found.data}
      onSaving={onSaving}
      typeSelect={null}
    />
  );
}

type EditorBodyProps = {
  id: string | null;
  type: KnowledgeType;
  setType: (type: KnowledgeType) => void;
  saving: boolean;
  onSaving: (saving: boolean) => void;
};

// With an id the page edits that answer; without one it adds new knowledge of any type.
export function KnowledgeEditor({ id }: { id: string | null }) {
  const canEdit = Boolean(useSessionContext().data?.currentStore?.canEditStoreSettings);
  const [type, setType] = useState<KnowledgeType>('answer');
  const [saving, setSaving] = useState(false);
  return (
    <main className="space-y-4 p-4 md:p-6">
      <header className="flex flex-wrap items-center gap-3">
        <Link
          href={agentHref({ tab: 'knowledge' })}
          aria-label="Back to Knowledge"
          className="flex size-9 items-center justify-center rounded-md bg-border hover:bg-border-strong"
        >
          <ArrowLeft aria-hidden="true" size={16} strokeWidth={1.75} />
        </Link>
        <h1 className="flex-1 text-lg font-semibold">
          {id ? 'Edit Knowledge' : 'Add new Knowledge'}
        </h1>
        <Link
          href={agentHref({ tab: 'knowledge' })}
          className={cn(
            buttonVariants({ variant: 'secondary', size: 'sm' }),
            'border-0 bg-border hover:bg-border-strong',
          )}
        >
          Cancel
        </Link>
        <Button type="submit" size="sm" form={formId} loading={saving} disabled={!canEdit}>
          Save
        </Button>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <section className="rounded-lg border border-border bg-surface p-4">
          <EditorBody {...{ id, type, setType, saving, onSaving: setSaving }} />
        </section>
        <LiveTest />
      </div>
    </main>
  );
}

function LiveTest() {
  const chat = useAgentChat();
  return (
    <section aria-labelledby="live-test" className="rounded-lg border border-border bg-surface p-4">
      <h2 id="live-test" className="mb-3 text-sm font-semibold">
        Live test
      </h2>
      <AgentChatWidget chat={chat} />
    </section>
  );
}

function TypeSelect({
  type,
  onChange,
  disabled,
}: {
  type: KnowledgeType;
  onChange: (type: KnowledgeType) => void;
  disabled: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <span id="knowledge-type" className="block text-sm font-medium">
        Knowledge Type
      </span>
      <Select
        value={type}
        disabled={disabled}
        onValueChange={(next) => onChange(next as KnowledgeType)}
      >
        <SelectTrigger aria-labelledby="knowledge-type">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {types.map((name) => (
            <SelectItem key={name} value={name}>
              {typeLabels[name]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

type KnowledgeFormProps = {
  type: KnowledgeType;
  item: KnowledgeItemResponse | undefined;
  onSaving: (saving: boolean) => void;
  typeSelect: ReactNode;
};

function KnowledgeForm({ type, item, onSaving, typeSelect }: KnowledgeFormProps) {
  if (type === 'answer') return <AnswerForm {...{ item, onSaving, typeSelect }} />;
  if (type === 'link') return <LinkForm {...{ onSaving, typeSelect }} />;
  return <FileForm kind={type} {...{ onSaving, typeSelect }} />;
}

function useLeaveToKnowledge() {
  const router = useRouter();
  return () => router.push(agentHref({ tab: 'knowledge' }));
}

function RootError() {
  const { formState } = useFormContext();
  return formState.errors.root ? (
    <p role="alert" className="text-sm text-danger">
      {formState.errors.root.message}
    </p>
  ) : null;
}

function AnswerForm({
  item,
  onSaving,
  typeSelect,
}: Pick<KnowledgeFormProps, 'item' | 'onSaving' | 'typeSelect'>) {
  const form = useForm({
    resolver: zodResolver(answerSchema),
    defaultValues: {
      title: item?.title ?? '',
      question: item?.question ?? '',
      answer: item?.answer ?? '',
      keywords: item?.keywords.join(', ') ?? '',
    },
  });
  const save = useSaveKnowledgeAnswer();
  const toast = useToast();
  const leave = useLeaveToKnowledge();
  const submit = form.handleSubmit(async (values) => {
    onSaving(true);
    try {
      await save.mutateAsync({
        id: item?.id ?? null,
        ...values,
        title: values.title || undefined,
        keywords: splitKeywords(values.keywords),
      });
      toast('Saved. Dakly uses this answer when customers ask about it.');
      leave();
    } catch (error) {
      formError(error, form.setError);
      onSaving(false);
    }
  });
  return (
    <FormProvider {...form}>
      <form id={formId} onSubmit={submit} aria-label="Add knowledge" className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField name="title" label="Title">
            {(control) => (
              <Input
                {...control}
                placeholder="e.g. Customers question & answer?"
                {...form.register('title')}
              />
            )}
          </FormField>
          {typeSelect}
        </div>
        <AnswerFields />
        <RootError />
      </form>
    </FormProvider>
  );
}

// Owners paste "urbantrend.com.bd/delivery" without the scheme; add it before the shared check.
const linkSchema = z.strictObject({
  url: z
    .string()
    .trim()
    .min(1, 'Paste the link to a page.')
    .transform((text) => (/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`))
    .refine(
      (text) => knowledgeLinkSchema.safeParse(text).success,
      'Paste a web link, such as https://yourshop.com',
    ),
});

function LinkForm({ onSaving, typeSelect }: Pick<KnowledgeFormProps, 'onSaving' | 'typeSelect'>) {
  const form = useForm({ resolver: zodResolver(linkSchema), defaultValues: { url: '' } });
  const save = useSaveKnowledgeLink();
  const leave = useLeaveToKnowledge();
  const submit = form.handleSubmit(async ({ url }) => {
    onSaving(true);
    try {
      await save.mutateAsync(url);
      leave();
    } catch (error) {
      formError(error, form.setError);
      onSaving(false);
    }
  });
  return (
    <FormProvider {...form}>
      <form id={formId} onSubmit={submit} aria-label="Add knowledge" className="space-y-4">
        {typeSelect}
        <FormField
          name="url"
          label="Page link"
          hint="Dakly reads this one page. Prices, stock and discounts always come from your products, never from the page."
        >
          {(control) => (
            <Input
              {...control}
              inputMode="url"
              placeholder="e.g. https://yourshop.com/delivery"
              {...form.register('url')}
            />
          )}
        </FormField>
        <RootError />
      </form>
    </FormProvider>
  );
}

function useFileSubmit(kind: 'pdf' | 'csv', onSaving: (saving: boolean) => void) {
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [imported, setImported] = useState<KnowledgeCsvImportResponse | null>(null);
  const upload = useUploadKnowledgeFile();
  const importCsv = useImportKnowledgeCsv();
  const leave = useLeaveToKnowledge();
  const choose = (chosen: File) => {
    setFile(chosen);
    setError(null);
    setImported(null);
  };
  const submit = async () => {
    if (!file) return setError(kind === 'pdf' ? 'Choose a PDF first.' : 'Choose a CSV file first.');
    setError(null);
    onSaving(true);
    try {
      if (kind === 'pdf') await upload.mutateAsync(file);
      else {
        const result = await importCsv.mutateAsync(await file.text());
        if (result.errors.length > 0) {
          setImported(result);
          onSaving(false);
          return;
        }
      }
      leave();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not add this. Try again.');
      onSaving(false);
    }
  };
  return { file, error, imported, choose, submit, leave };
}

function FileForm({
  kind,
  onSaving,
  typeSelect,
}: { kind: 'pdf' | 'csv' } & Pick<KnowledgeFormProps, 'onSaving' | 'typeSelect'>) {
  const { file, error, imported, choose, submit, leave } = useFileSubmit(kind, onSaving);
  return (
    <form
      id={formId}
      aria-label="Add knowledge"
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {typeSelect}
      <p className="text-sm font-medium">{kind === 'pdf' ? 'Upload PDF' : 'Upload CSV'}</p>
      <KnowledgeFileDrop
        label={kind === 'pdf' ? 'Choose a PDF' : 'Choose a CSV file'}
        accept={kind === 'pdf' ? 'application/pdf,text/plain' : '.csv,text/csv'}
        limit={
          kind === 'pdf'
            ? `PDF or text, up to ${megabytes} MB`
            : 'Up to 200 rows, 500,000 characters'
        }
        file={file}
        onFile={choose}
      />
      <p className="text-sm text-text-muted">
        {kind === 'pdf'
          ? 'Upload a PDF to help your AI Agent answer customer questions using its content.'
          : 'The first row names the columns: question and answer are needed; title and keywords are optional.'}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
      {imported ? <ImportResult result={imported} onDone={leave} /> : null}
    </form>
  );
}

const csvProblemLines = {
  title: 'Keep the title under 120 characters.',
  question: 'Write the question.',
  answer: 'Write the answer.',
  keywords: 'Use at most 10 keywords.',
} as const;

function ImportResult({
  result,
  onDone,
}: {
  result: KnowledgeCsvImportResponse;
  onDone: () => void;
}) {
  return (
    <div role="alert" className="space-y-2 rounded-lg bg-warning-soft p-3">
      <p className="font-medium">
        Added {result.createdCount}. {result.errors.length} rows could not be added:
      </p>
      <ul className="list-disc pl-5 text-sm">
        {result.errors.map((problem) => (
          <li key={`${problem.row}-${problem.column}`}>
            Row {problem.row}: {csvProblemLines[problem.column]}
          </li>
        ))}
      </ul>
      <Button variant="secondary" onClick={onDone}>
        Done
      </Button>
    </div>
  );
}
