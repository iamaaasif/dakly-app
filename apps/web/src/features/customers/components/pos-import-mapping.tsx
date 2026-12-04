import { Controller, type UseFormReturn } from 'react-hook-form';

import type { PosImportMapping, StartPosImportInput } from '@dakly/contracts/pos-imports';
import { Button } from '@dakly/ui/button';
import { Label } from '@dakly/ui/label';

const labels = {
  reference: 'Sale reference',
  soldAt: 'Sale date',
  total: 'Amount',
  phone: 'Phone',
  name: 'Customer name',
} as const;
type Field = keyof PosImportMapping;
const fields = Object.keys(labels) as Field[];

export function guessPosMapping(header: string[]) {
  return Object.fromEntries(
    fields.flatMap((field) => {
      const index = header.findIndex(
        (column) => column.trim().toLowerCase() === labels[field].toLowerCase(),
      );
      return index < 0 ? [] : [[field, index]];
    }),
  );
}

type MappingProps = {
  form: UseFormReturn<StartPosImportInput>;
  header: string[];
  onPreview: (input: StartPosImportInput) => void;
  pending: boolean;
  error: string | undefined;
};

export function PosImportMappingForm({ form, header, onPreview, pending, error }: MappingProps) {
  const validation = form.formState.errors.mapping?.message;
  return (
    <form onSubmit={form.handleSubmit(onPreview)} className="space-y-4">
      <p className="text-sm text-text-muted">Match the CSV columns to the sale fields.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {fields.map((field) => (
          <MappingField key={field} name={field} header={header} control={form.control} />
        ))}
      </div>
      {(validation || error) && (
        <p role="alert" className="text-sm text-danger">
          {validation ?? error}
        </p>
      )}
      <Button type="submit" loading={pending}>
        Preview sales
      </Button>
    </form>
  );
}

function MappingField({
  name,
  header,
  control,
}: {
  name: Field;
  header: string[];
  control: MappingProps['form']['control'];
}) {
  const optional = name === 'phone' || name === 'name';
  const id = `pos-import-${name}`;
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>
        {labels[name]}
        {optional ? ' (optional)' : ''}
      </Label>
      <Controller
        name={`mapping.${name}`}
        control={control}
        render={({ field, fieldState }) => (
          <>
            <select
              id={id}
              name={field.name}
              ref={field.ref}
              onBlur={field.onBlur}
              value={field.value ?? ''}
              onChange={({ currentTarget: { value } }) =>
                field.onChange(value === '' ? undefined : Number(value))
              }
              aria-invalid={Boolean(fieldState.error)}
              aria-describedby={fieldState.error ? `${id}-error` : undefined}
              className="min-h-10 w-full min-w-0 rounded-md border border-input-border bg-surface px-3 py-2 text-base text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-invalid:border-danger"
            >
              <option value="">Choose a column</option>
              {header.map((label, index) => (
                <option key={index} value={index}>
                  {label || `Column ${index + 1}`}
                </option>
              ))}
            </select>
            {fieldState.error && (
              <p id={`${id}-error`} className="text-sm text-danger">
                Choose the {labels[name].toLowerCase()} column.
              </p>
            )}
          </>
        )}
      />
    </div>
  );
}
