'use client';
import type { RefundablePayment } from '@dakly/contracts/admin-refunds';
import { formatMoney } from '@dakly/contracts/money';
import { Card } from '@dakly/ui/card';
import { Skeleton } from '@dakly/ui/skeleton';

import { useRefundablePayments } from '../api/refunds';
import { PendingRefunds } from './pending-refunds';
import { RefundForm } from './refund-form';
import { formatDate } from '@/lib/format-date';

function PaymentCard({ storeId, payment }: { storeId: string; payment: RefundablePayment }) {
  return (
    <Card className="space-y-3">
      <p className="font-semibold">
        {formatMoney(payment.paidPoisha)} by {payment.gateway}
        {payment.succeededAt ? `, paid ${formatDate(payment.succeededAt)}` : ''}
      </p>
      <p className="text-muted break-all">
        Transaction {payment.gatewayTransactionId ?? 'unknown'}. Refunded{' '}
        {formatMoney(payment.refundedPoisha)}, left to refund{' '}
        {formatMoney(payment.refundablePoisha)}.
      </p>
      {payment.refundablePoisha > 0 ? (
        <RefundForm storeId={storeId} payment={payment} />
      ) : (
        <p>Fully refunded.</p>
      )}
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
        <PaymentCard key={payment.id} storeId={storeId} payment={payment} />
      ))}
      <PendingRefunds storeId={storeId} />
    </section>
  );
}
