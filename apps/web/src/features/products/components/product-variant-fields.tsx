import type { ComponentProps } from 'react';

import { storeCurrency } from '@dakly/contracts/money';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';

export function VariantAmountInput({ className, ...props }: ComponentProps<typeof Input>) {
  return (
    <div className="relative min-w-0">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 start-2.5 flex items-center text-sm text-text-muted"
      >
        {storeCurrency.symbol}
      </span>
      <Input {...props} className={cn(className, 'ps-6')} />
    </div>
  );
}
