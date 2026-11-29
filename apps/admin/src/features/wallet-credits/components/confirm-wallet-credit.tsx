'use client';
import { useEffect, useRef } from 'react';

import { formatCount, formatMoney } from '@dakly/contracts/money';
import type { WalletCreditPreview, WalletCreditResponse } from '@dakly/contracts/wallets';
import { Button } from '@dakly/ui/button';

import { useConfirmWalletCredit } from '../api/wallet-credits';
import { creditAmountText } from './wallet-credit-schema';
import { formatDate } from '@/lib/format-date';

function balanceText(result: WalletCreditResponse): string {
  return result.wallet === 'whatsapp_poisha'
    ? `WhatsApp balance is now ${formatMoney(result.balanceQuantity)}.`
    : `SMS credits are now ${formatCount(result.balanceQuantity)}.`;
}

export function ConfirmWalletCredit({
  storeId,
  preview,
  onClose,
}: {
  storeId: string;
  preview: WalletCreditPreview;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const confirm = useConfirmWalletCredit(storeId);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const effect = preview.effect;
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="wallet-credit-title"
      className="m-auto w-full max-w-lg space-y-4 rounded-md border border-border bg-surface p-5 text-text"
    >
      <h2 id="wallet-credit-title" className="text-lg font-semibold">
        Confirm credit
      </h2>
      <p className="break-words">Shop: {effect.shopName}</p>
      <p>Credit: {creditAmountText(effect)}</p>
      <p className="break-words">Reason: {effect.reason}</p>
      <p>
        Confirm by {formatDate(effect.confirmBy)}. The credit is recorded in staff and shop history
        and cannot be undone.
      </p>
      {confirm.error ? <p role="alert">{confirm.error.message}</p> : null}
      {confirm.data ? <p role="status">Credit added. {balanceText(confirm.data)}</p> : null}
      <div className="flex flex-wrap gap-3">
        {!confirm.isSuccess ? (
          <Button
            loading={confirm.isPending}
            onClick={() => confirm.mutate({ effect, proof: preview.proof, confirmed: true })}
          >
            Confirm credit
          </Button>
        ) : null}
        <Button
          variant="secondary"
          disabled={confirm.isPending}
          onClick={() => dialog.current?.close()}
        >
          {confirm.isSuccess ? 'Close' : 'Cancel'}
        </Button>
      </div>
    </dialog>
  );
}
