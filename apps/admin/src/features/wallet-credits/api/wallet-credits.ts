import { useMutation } from '@tanstack/react-query';

import type {
  WalletCreditConfirmation,
  WalletCreditPreview,
  WalletCreditRequest,
  WalletCreditResponse,
} from '@dakly/contracts/wallets';

import { adminApi } from '@/lib/api-client';

export function useWalletCreditPreview(storeId: string) {
  return useMutation({
    mutationFn: (input: WalletCreditRequest) =>
      adminApi<WalletCreditPreview>(`stores/${storeId}/wallet-credits/preview`, input),
  });
}

export function useConfirmWalletCredit(storeId: string) {
  return useMutation({
    mutationFn: (input: WalletCreditConfirmation) =>
      adminApi<WalletCreditResponse>(`stores/${storeId}/wallet-credits`, input),
  });
}
