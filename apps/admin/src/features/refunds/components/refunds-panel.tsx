'use client';
import type { RefundablePayment } from '@dakly/contracts/admin-refunds';
import { aiTopUpRefundBlockMessages } from '@dakly/contracts/ai-credits';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Card } from '@dakly/ui/card';
import { Skeleton } from '@dakly/ui/skeleton';

import { useRefundablePayments, type RefundTarget } from '../api/refunds';
import { PendingRefunds } from './pending-refunds';
import { RefundForm } from './refund-form';
import { formatDate } from '@/lib/format-date';

function TopUpNote({ payment }: { payment: RefundablePayment }) {
  if (!payment.aiTopUp) return null;
  const { blockedReason, credits } = payment.aiTopUp;
  return (
    <>
      <p>
        AI credit top-up of {formatCount(credits)} credits. A refund takes the credits back and
        issues a credit note. It must be the full amount.
      </p>
      {payment.refundablePoisha > 0 && blockedReason ? (
        <p role="status">Cannot be refunded: {aiTopUpRefundBlockMessages[blockedReason]}.</p>
      ) : null}
    </>
  );
}

export function RefundPaymentCard({
  target,
  payment,
}: {
  target: RefundTarget;
  payment: RefundablePayment;
}) {
  return (
    <Card className="space-y-3">
      <p className="font-semibold">
        {formatMoney(payment.paidPoisha)} by {payment.gateway}
        {payment.succeededAt ? `, paid ${formatDate(payment.succeededAt)}` : ''}
      </p>
      <p className="break-all text-text-muted">
        Transaction {payment.gatewayTransactionId ?? 'unknown'}. Refunded{' '}
        {formatMoney(payment.refundedPoisha)}, left to refund{' '}
        {formatMoney(payment.refundablePoisha)}.
      </p>
      <TopUpNote payment={payment} />
      {payment.refundablePoisha <= 0 ? (
        <p>
          {payment.refundedPoisha === payment.paidPoisha
            ? 'Fully refunded.'
            : 'The remaining amount is reserved for pending refunds.'}
        </p>
      ) : null}
      {payment.refundablePoisha > 0 && !payment.aiTopUp?.blockedReason ? (
        <RefundForm target={target} payment={payment} />
      ) : null}
    </Card>
  );
}

export function RefundsPanel({ storeId }: { storeId: string }) {
  const { data, error, isPending } = useRefundablePayments(storeId);
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Refund a billing payment</h2>
      <p>
        Refunds go back through the gateway Dakly was paid on. Nagad has no refund API: refund in
        the Nagad merchant panel, then record it here.
      </p>
      {isPending ? <Skeleton className="h-20 w-full" /> : null}
      {error ? <p role="alert">{error.message}</p> : null}
      {data?.payments.length === 0 ? <p>This shop has no verified billing payments.</p> : null}
      {data?.payments.map((payment) => (
        <RefundPaymentCard key={payment.id} target={{ storeId }} payment={payment} />
      ))}
      <PendingRefunds storeId={storeId} />
    </section>
  );
}
