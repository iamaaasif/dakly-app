'use client';
import { useFormContext, useWatch } from 'react-hook-form';

import type { ProductFormValues } from '@dakly/contracts/products';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

import { sharedStockThreshold } from '../product-variant-grid';

export function ProductWarnAtField() {
  const form = useFormContext<ProductFormValues>();
  const value = useWatch({
    control: form.control,
    name: 'variants',
    compute: (variants) => sharedStockThreshold(variants ?? []),
  });
  return (
    <FormField
      name="variants.0.lowStockThreshold"
      label="Low stock threshold"
      hint="Notify when stock falls below this amount."
    >
      {(control) => (
        <Input
          {...control}
          inputMode="numeric"
          placeholder={value === undefined ? 'Mixed thresholds' : 'Shop setting'}
          value={String(value ?? '')}
          onChange={(event) => {
            const typed = event.target.value.replace(/\D/g, '');
            (form.getValues('variants') ?? []).forEach((_, index) =>
              form.setValue(`variants.${index}.lowStockThreshold`, typed, { shouldDirty: true }),
            );
          }}
        />
      )}
    </FormField>
  );
}
