'use client';

import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect } from 'react';

import type { AiCreditPurchase } from '@dakly/contracts/ai-credits';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { buttonVariants } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useCreditPurchase } from '../api/ai-credit-purchases';
import { BillingLayout } from './billing-layout';

const states: Record<AiCreditPurchase['status'], { title: string; note: string }> = {
  pending: { title: 'Payment pending', note: 'We’re waiting for confirmation from Nagad.' },
  paid: { title: 'AI credits added', note: 'Your payment has been confirmed.' },
  failed: { title: 'Payment failed', note: 'You can start another top-up from Billing.' },
  expired: { title: 'Payment expired', note: 'Review a new quote to start another top-up.' },
  cancelled: { title: 'Payment cancelled', note: 'You can start another top-up from Billing.' },
  needs_review: {
    title: 'Payment under review',
    note: 'We’ll update this purchase when the review is complete.',
  },
};

export function CreditPurchaseScreen({ purchaseId }: { purchaseId: string }) {
  const purchase = useCreditPurchase(purchaseId);
  const client = useQueryClient();
  const status = purchase.data?.status;
  useEffect(() => {
    if (status === 'paid')
      void client.invalidateQueries({
        predicate: ({ queryKey }) =>
          queryKey[0] === 'billing' &&
          ['overview', 'usage', 'invoices'].includes(String(queryKey[2])),
      });
  }, [client, status]);
  return (
    <BillingLayout active="Overview">
      {purchase.isError && (
        <QueryError
          message="Could not load the payment status."
          onRetry={() => void purchase.refetch()}
        />
      )}
      {!purchase.isError && !purchase.data && <Skeleton className="h-40 w-full" />}
      {purchase.data && <PurchaseResult purchase={purchase.data} />}
    </BillingLayout>
  );
}

function PurchaseResult({ purchase }: { purchase: AiCreditPurchase }) {
  const state = states[purchase.status];
  return (
    <Card className="space-y-4 p-5 shadow-none">
      <div role="status">
        <h2 className="text-lg font-semibold">{state.title}</h2>
        <p className="mt-1 text-sm text-text-muted">{state.note}</p>
      </div>
      <p className="text-sm">
        {formatCount(purchase.credits)} AI credits · {formatMoney(purchase.totalPoisha)}
      </p>
      <div className="flex flex-wrap gap-3">
        <Link href="/billing" className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          Back to Billing
        </Link>
        {purchase.invoiceId && (
          <a
            href={`/billing/invoices/${purchase.invoiceId}/print#print`}
            target="_blank"
            rel="noreferrer"
            className={buttonVariants({ size: 'sm' })}
          >
            View receipt
          </a>
        )}
        {purchase.status === 'pending' && purchase.redirectUrl && (
          <a href={purchase.redirectUrl} className={buttonVariants({ size: 'sm' })}>
            Continue to Nagad
          </a>
        )}
      </div>
    </Card>
  );
}
