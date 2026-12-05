'use client';
import { useId } from 'react';
import { useController } from 'react-hook-form';

import type { ProductFormValues } from '@dakly/contracts/products';
import { Checkbox } from '@dakly/ui/checkbox';
import { Label } from '@dakly/ui/label';

// Switching this off keeps the stock number typed so far; it comes back when switched on again.
export function ProductTrackStock() {
  const { field } = useController<ProductFormValues, 'isStockTracked'>({ name: 'isStockTracked' });
  const id = useId();

  return (
    <div className="flex min-h-10 items-center gap-2 max-md:min-h-11">
      <Checkbox
        id={id}
        checked={field.value}
        onCheckedChange={(checked) => field.onChange(checked === true)}
      />
      <Label htmlFor={id} className="cursor-pointer text-base font-normal">
        Track stock availability
      </Label>
    </div>
  );
}
