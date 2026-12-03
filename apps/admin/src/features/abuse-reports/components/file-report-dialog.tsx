import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';

import { fileAbuseReportSchema, type FileAbuseReportInput } from '@dakly/contracts/abuse-reports';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Textarea } from '@dakly/ui/textarea';

import { useFileAbuseReport } from '../api/file-abuse-report';
import { reportCategories } from './report-labels';

type FileReportDialogProps = {
  storeId: string;
  onClose: () => void;
  onSaved: () => void;
};

export function FileReportDialog({ storeId, onClose, onSaved }: FileReportDialogProps) {
  const file = useFileAbuseReport(storeId);
  const form = useForm<FileAbuseReportInput>({ resolver: zodResolver(fileAbuseReportSchema) });

  return (
    <Dialog
      title="File abuse report"
      subtitle={`Shop ${storeId}`}
      open
      onClose={onClose}
      closeDisabled={file.isPending}
    >
      <FormProvider {...form}>
        <form
          method="post"
          className="space-y-4"
          onSubmit={form.handleSubmit((input) => file.mutate(input, { onSuccess: onSaved }))}
        >
          <fieldset disabled={file.isPending} className="space-y-4">
            <FormField name="category" label="Category">
              {(control) => (
                <select
                  {...control}
                  {...form.register('category')}
                  className="h-10 w-full rounded-md border border-input-border bg-surface px-3 text-text"
                >
                  <option value="">Choose a category</option>
                  {Object.entries(reportCategories).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            <FormField
              name="description"
              label="Summary"
              hint="Enter 10 to 1000 characters. Leave out customer messages, contact details and file links."
            >
              {(control) => <Textarea {...control} {...form.register('description')} />}
            </FormField>
          </fieldset>
          {file.error ? (
            <p className="text-danger" role="alert">
              {file.error.message}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={file.isPending} onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={file.isPending}>
              File report
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}
