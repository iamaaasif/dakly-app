import type { ShopBillingQuery, ShopBillingResponse } from '@dakly/contracts/admin-shop-billing';
import { formatMoney } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';

import { formatDate } from '@/lib/format-date';

export function BillingHistory({
  history,
  query,
}: {
  history: ShopBillingResponse;
  query: ShopBillingQuery;
}) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <InvoiceHistory history={history.invoices} cursor={query.invoiceCursor} />
      <PaymentHistory history={history.payments} cursor={query.paymentCursor} />
    </div>
  );
}

function InvoiceHistory({
  history,
  cursor,
}: {
  history: ShopBillingResponse['invoices'];
  cursor?: string;
}) {
  return (
    <Card className="space-y-3 p-4">
      <h3 className="font-semibold">Invoices and credit notes</h3>
      {history.invoices.length === 0 ? <p>No invoices or credit notes on this page.</p> : null}
      <ul className="divide-y divide-border">
        {history.invoices.map((invoice) => (
          <li key={invoice.id} className="space-y-1 py-2">
            <p className="font-medium break-words">
              {invoice.number} · {formatMoney(invoice.totalPoisha)}
            </p>
            <p>
              {invoice.kind === 'credit_note' ? 'Credit note' : 'Invoice'} · {invoice.status}
            </p>
            <p className="text-sm text-text-muted">{invoice.description}</p>
            <time dateTime={invoice.issuedAt} className="text-sm text-text-muted">
              {formatDate(invoice.issuedAt)}
            </time>
          </li>
        ))}
      </ul>
      <HistoryPage
        kind="invoiceCursor"
        label="invoices"
        cursor={cursor}
        next={history.nextCursor}
      />
    </Card>
  );
}

function PaymentHistory({
  history,
  cursor,
}: {
  history: ShopBillingResponse['payments'];
  cursor?: string;
}) {
  return (
    <Card className="space-y-3 p-4">
      <h3 className="font-semibold">Payments</h3>
      {history.rows.length === 0 ? <p>No billing payments on this page.</p> : null}
      <ul className="divide-y divide-border">
        {history.rows.map((payment) => (
          <li key={payment.id} className="space-y-1 py-2">
            <p className="font-medium">
              {formatMoney(payment.verifiedAmountPoisha ?? payment.amountPoisha)} ·{' '}
              {payment.status.replaceAll('_', ' ')}
            </p>
            <p className="capitalize">
              {payment.gateway} · {payment.purpose.replaceAll('_', ' ')}
              {payment.isSandbox ? ' · Sandbox' : ''}
            </p>
            {payment.refundedPoisha ? <p>Refunded {formatMoney(payment.refundedPoisha)}</p> : null}
            <time dateTime={payment.createdAt} className="text-sm text-text-muted">
              {formatDate(payment.createdAt)}
            </time>
          </li>
        ))}
      </ul>
      <HistoryPage
        kind="paymentCursor"
        label="payments"
        cursor={cursor}
        next={history.nextCursor}
      />
    </Card>
  );
}

function HistoryPage({
  kind,
  label,
  cursor,
  next,
}: {
  kind: keyof ShopBillingQuery;
  label: string;
  cursor?: string;
  next: string | null;
}) {
  function changePage(value: string | null) {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set(kind, value);
    else url.searchParams.delete(kind);
    window.history.pushState(null, '', url.href);
  }
  return (
    <div className="flex flex-wrap gap-2">
      {cursor ? (
        <Button variant="secondary" onClick={() => changePage(null)}>
          Latest {label}
        </Button>
      ) : null}
      {next ? (
        <Button variant="secondary" onClick={() => changePage(next)}>
          Older {label}
        </Button>
      ) : null}
    </div>
  );
}
