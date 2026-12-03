import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { formatCount } from '@dakly/contracts/money';
import {
  startPosImportSchema,
  type PosImportPreview,
  type PosPreviewResult,
  type StartPosImportInput,
} from '@dakly/contracts/pos-imports';
import { Button, buttonVariants } from '@dakly/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import { usePosImport } from '../api/pos-import';
import { guessPosMapping, PosImportMappingForm } from './pos-import-mapping';
import { ImportStepHeader } from '@/components/import-step-header';
import { ImportUploadStep, type UploadedImport } from '@/components/import-upload-step';
import { SessionDialog as Dialog } from '@/components/session-dialog';
import { isImportFinished, useImportProgress } from '@/lib/use-import-progress';

const steps = ['Upload', 'Map fields', 'Preview', 'Results'] as const;
const template = {
  filename: 'dakly-pos-sales-template.csv',
  csv: 'Sale reference,Sale date,Amount,Phone,Customer name\r\nS-1001,2026-11-30,1500.45,01712345678,Rahima Akter\r\n',
};

export function PosImportDialog({ onClose }: { onClose: () => void }) {
  const [upload, setUpload] = useState<UploadedImport>();
  return (
    <Dialog open title="Import POS sales CSV" onClose={onClose} className="max-w-3xl">
      {upload ? (
        <PosImportDetails upload={upload} onDone={onClose} />
      ) : (
        <>
          <ImportStepHeader steps={steps} step={0} nameEachStep />
          <ImportUploadStep
            path="/pos-imports"
            rowName="sales"
            fileLabel="POS sales CSV"
            template={template}
            onUploaded={setUpload}
          />
        </>
      )}
    </Dialog>
  );
}

function PosImportDetails({ upload, onDone }: { upload: UploadedImport; onDone: () => void }) {
  const form = useForm<StartPosImportInput>({
    resolver: zodResolver(startPosImportSchema),
    defaultValues: { mapping: guessPosMapping(upload.preview.header) },
  });
  const { preview, start } = usePosImport(upload.importId);
  let step = 1;
  let content = (
    <PosImportMappingForm
      form={form}
      header={upload.preview.header}
      onPreview={(body) => preview.mutate(body)}
      pending={preview.isPending}
      error={preview.error?.message}
    />
  );
  if (preview.data) {
    step = 2;
    content = (
      <PosPreview
        data={preview.data}
        pending={start.isPending}
        error={start.error?.message}
        onBack={() => {
          preview.reset();
          start.reset();
        }}
        onStart={form.handleSubmit((body) => start.mutate(body))}
      />
    );
  }
  if (start.isSuccess) {
    step = 3;
    content = <PosImportResult importId={upload.importId} onDone={onDone} />;
  }
  return (
    <>
      <ImportStepHeader steps={steps} step={step} nameEachStep />
      {content}
    </>
  );
}

const results: Record<PosPreviewResult, string> = {
  new: 'New sale',
  linked: 'Matches a customer',
  already_imported: 'Already imported',
  conflict: 'Conflicting sale',
  invalid: 'Invalid row',
};

function PosPreview({
  data,
  pending,
  error,
  onBack,
  onStart,
}: {
  data: PosImportPreview;
  pending: boolean;
  error: string | undefined;
  onBack: () => void;
  onStart: () => void;
}) {
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {Object.entries(results).map(([key, label]) => (
          <div key={key} className="rounded-md border border-border p-3">
            <dt className="text-sm text-text-muted">{label}</dt>
            <dd className="font-semibold">{formatCount(data.counts[key as PosPreviewResult])}</dd>
          </div>
        ))}
      </dl>
      <div className="max-h-72 overflow-y-auto rounded-md border border-border">
        <Table aria-label="Sale reconciliation">
          <TableHeader>
            <TableRow>
              <TableHead>Row</TableHead>
              <TableHead>Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.rows.map(({ rowNumber, result, message }) => (
              <TableRow key={rowNumber}>
                <TableCell>{rowNumber}</TableCell>
                <TableCell className="whitespace-normal">
                  <p>{results[result]}</p>
                  {message && <p className="text-sm text-text-muted">{message}</p>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onBack} disabled={pending}>
          Back
        </Button>
        <Button onClick={onStart} loading={pending}>
          Import sales
        </Button>
      </div>
    </div>
  );
}

function PosImportResult({ importId, onDone }: { importId: string; onDone: () => void }) {
  const run = useImportProgress(importId, {
    path: '/pos-imports',
    queryKey: (tag) => ['pos-import', tag, importId],
  });
  const result = run.data;
  if (run.error)
    return (
      <p role="alert" className="text-sm text-danger">
        {run.error.message}
      </p>
    );
  if (!result || !isImportFinished(result.status)) return <p role="status">Importing sales…</p>;
  return (
    <div className="space-y-4">
      <p role="status" className="font-semibold">
        {result.status === 'done' ? 'Sales import complete' : 'Sales import failed'}
      </p>
      <p>
        {formatCount(result.rowsAdded ?? 0)} added · {formatCount(result.rowsSkipped ?? 0)} skipped
        · {formatCount(result.rowsFailed ?? 0)} with errors
      </p>
      <div className="flex flex-wrap gap-2">
        {result.reportUrl && (
          <a
            className={buttonVariants({ variant: 'secondary' })}
            href={result.reportUrl}
            rel="noreferrer"
            target="_blank"
          >
            Download report
          </a>
        )}
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}
