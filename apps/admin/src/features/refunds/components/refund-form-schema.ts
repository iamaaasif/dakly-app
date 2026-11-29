import { z } from 'zod';

import { refundRequestSchema } from '@dakly/contracts/admin-refunds';

// Staff type taka with up to two decimals; the string goes to poisha without a float.
const takaText = z.string().regex(/^\d{1,9}(\.\d{1,2})?$/, 'Enter an amount such as 120 or 120.50');

export const refundFormSchema = refundRequestSchema
  .pick({ reason: true })
  .extend({ amount: takaText, confirmed: z.literal(true, { error: 'Confirm the refund' }) });
export type RefundFormValues = z.infer<typeof refundFormSchema>;

export function takaTextToPoisha(amount: string): number {
  const [whole = '0', fraction = ''] = amount.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}
