import { z } from 'zod';

import { formatCount, formatMoney } from '@dakly/contracts/money';
import {
  walletCreditRequestSchema,
  type WalletCreditPreview,
  type WalletCreditRequest,
} from '@dakly/contracts/wallets';

const POISHA_PER_TAKA = 100;

// Staff type whole taka for the WhatsApp balance and a count for SMS credits.
export const walletCreditFormSchema = walletCreditRequestSchema
  .pick({ wallet: true, reason: true })
  .extend({ amount: z.number().int().min(1).max(10_000_000) });
export type WalletCreditFormValues = z.infer<typeof walletCreditFormSchema>;

export function toCreditRequest(values: WalletCreditFormValues): WalletCreditRequest {
  const quantity =
    values.wallet === 'whatsapp_poisha' ? values.amount * POISHA_PER_TAKA : values.amount;
  return { wallet: values.wallet, quantity, reason: values.reason };
}

export function creditAmountText(effect: WalletCreditPreview['effect']): string {
  return effect.wallet === 'whatsapp_poisha'
    ? `${formatMoney(effect.quantity)} of WhatsApp balance`
    : `${formatCount(effect.quantity)} SMS credits`;
}
