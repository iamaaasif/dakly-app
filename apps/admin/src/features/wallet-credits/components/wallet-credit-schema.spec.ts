import { describe, expect, it } from 'vitest';

import type { WalletCreditPreview } from '@dakly/contracts/wallets';

import { creditAmountText, toCreditRequest, walletCreditFormSchema } from './wallet-credit-schema';

describe('wallet credit form', () => {
  it('turns whole taka for WhatsApp into poisha and keeps SMS credits as a count', () => {
    const reason = 'Sender name review took a week';
    expect(toCreditRequest({ wallet: 'whatsapp_poisha', amount: 250, reason })).toEqual({
      wallet: 'whatsapp_poisha',
      quantity: 25_000,
      reason,
    });
    expect(toCreditRequest({ wallet: 'sms_credits', amount: 250, reason })).toEqual({
      wallet: 'sms_credits',
      quantity: 250,
      reason,
    });
  });

  it('refuses a short reason, a fraction and a zero amount', () => {
    const valid = { wallet: 'sms_credits', amount: 10, reason: 'Goodwill after an outage' };
    expect(walletCreditFormSchema.safeParse(valid).success).toBe(true);
    expect(walletCreditFormSchema.safeParse({ ...valid, reason: 'short' }).success).toBe(false);
    expect(walletCreditFormSchema.safeParse({ ...valid, amount: 1.5 }).success).toBe(false);
    expect(walletCreditFormSchema.safeParse({ ...valid, amount: 0 }).success).toBe(false);
  });

  it('shows WhatsApp balance as taka and SMS credits as a count', () => {
    const effect = (wallet: WalletCreditPreview['effect']['wallet'], quantity: number) =>
      ({ wallet, quantity }) as WalletCreditPreview['effect'];
    expect(creditAmountText(effect('whatsapp_poisha', 25_050))).toBe('৳250.50 of WhatsApp balance');
    expect(creditAmountText(effect('sms_credits', 120_000))).toBe('1,20,000 SMS credits');
  });
});
