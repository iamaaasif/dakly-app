import { useEffect, useState } from 'react';

import type { AiCreditPurchase, AiCreditQuote } from '@dakly/contracts/ai-credits';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { ApiError } from '@dakly/ui/api-client';
import { Button } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';

import { useStartCreditPurchase } from '../api/ai-credit-purchases';
import { billingGatewayChoices } from '../billing-data';
import { SessionDialog } from '@/components/session-dialog';

export function CreditConfirmation({
  quote,
  onClose,
  onPurchase,
}: {
  quote: AiCreditQuote;
  onClose: () => void;
  onPurchase: (purchase: AiCreditPurchase) => void;
}) {
  const start = useStartCreditPurchase();
  const deadline = Date.parse(quote.expiresAt);
  const [expired, setExpired] = useState(() => deadline <= Date.now());
  useEffect(() => {
    const timeout = window.setTimeout(() => setExpired(true), Math.max(0, deadline - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [deadline]);
  const quoteExpired =
    expired || (start.error instanceof ApiError && start.error.code === 'AI_TOP_UP_QUOTE_EXPIRED');
  return (
    <SessionDialog
      open
      title="Confirm AI credit top-up"
      onClose={onClose}
      closeDisabled={start.isPending}
    >
      <CreditQuoteDetails quote={quote} />
      {quoteExpired && (
        <p role="alert" className="text-sm text-danger">
          This quote expired. Review the top-up again for a new quote.
        </p>
      )}
      {start.error && !quoteExpired && (
        <p role="alert" className="text-sm text-danger">
          {start.error.message}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" disabled={start.isPending} onClick={onClose}>
          {quoteExpired ? 'Back to top-up' : 'Cancel'}
        </Button>
        <Button
          disabled={quoteExpired}
          loading={start.isPending}
          onClick={() => {
            if (deadline <= Date.now()) return setExpired(true);
            start.mutate({ quoteId: quote.quoteId, gateway: 'nagad' }, { onSuccess: onPurchase });
          }}
        >
          Pay {formatMoney(quote.totalPoisha)} with Nagad
        </Button>
      </div>
    </SessionDialog>
  );
}

function CreditQuoteDetails({ quote }: { quote: AiCreditQuote }) {
  return (
    <>
      <dl className="space-y-2 border-b border-border pb-4 text-sm">
        <div className="flex justify-between">
          <dt>You get</dt>
          <dd>{formatCount(quote.credits)} AI credits</dd>
        </div>
        {quote.vatPoisha > 0 && (
          <div className="flex justify-between">
            <dt>VAT</dt>
            <dd>{formatMoney(quote.vatPoisha)}</dd>
          </div>
        )}
        <div className="flex justify-between font-semibold">
          <dt>Total</dt>
          <dd>{formatMoney(quote.totalPoisha)}</dd>
        </div>
      </dl>
      <fieldset className="my-4 space-y-2 text-sm">
        <legend className="font-semibold">Payment method</legend>
        {billingGatewayChoices.map(({ name, available }) => (
          <label
            key={name}
            className={cn(
              'flex min-h-10 items-center gap-3 rounded-lg border px-3 py-2',
              available ? 'border-action bg-primary-soft' : 'border-border text-text-muted',
            )}
          >
            <input
              className="accent-action"
              type="radio"
              name="credit-payment"
              checked={available}
              disabled={!available}
              readOnly
            />{' '}
            {name}
            {!available && ' · Coming soon'}
          </label>
        ))}
      </fieldset>
    </>
  );
}
