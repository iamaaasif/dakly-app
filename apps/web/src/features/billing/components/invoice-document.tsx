import type { InvoiceDetail } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';

import { formatLongDate } from '@/lib/format-date';

export function InvoiceDocument({ invoice }: { invoice: InvoiceDetail }) {
  const { billTo } = invoice;
  return (
    <article className="space-y-6 bg-surface p-6 text-text print:p-0">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold">
            {invoice.kind === 'credit_note' ? 'Credit note' : 'Tax invoice'}
          </h1>
          <p className="text-sm text-text-muted">Dakly</p>
        </div>
        <dl className="text-sm">
          <div className="flex gap-2">
            <dt className="text-text-muted">Number</dt>
            <dd className="font-semibold">{invoice.number}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-text-muted">Issued</dt>
            <dd>{formatLongDate(invoice.issuedAt)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="text-text-muted">Status</dt>
            <dd>{invoice.status === 'paid' ? 'Paid' : invoice.status}</dd>
          </div>
        </dl>
      </header>
      <section aria-label="Billed to" className="text-sm">
        <p className="text-text-muted">Billed to</p>
        <p className="font-semibold">{billTo.name}</p>
        {billTo.address ? <p>{billTo.address}</p> : null}
        {billTo.email ? <p>{billTo.email}</p> : null}
        {billTo.vatBin ? <p>BIN {billTo.vatBin}</p> : null}
      </section>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left text-text-muted">
            <th className="py-2 font-medium">Item</th>
            <th className="py-2 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((line) => (
            <tr key={line.name} className="border-b border-border">
              <td className="py-2">{line.name}</td>
              <td className="py-2 text-right">{formatMoney(line.amountPoisha)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="ml-auto w-full max-w-xs space-y-1 text-sm">
        <Total label="Subtotal" amount={invoice.subtotalPoisha} />
        {invoice.vatPoisha > 0 && (
          <Total label={`VAT (${invoice.vatRateBasisPoints / 100}%)`} amount={invoice.vatPoisha} />
        )}
        <Total label="Total" amount={invoice.totalPoisha} strong />
      </dl>
    </article>
  );
}

function Total({
  label,
  amount,
  strong = false,
}: {
  label: string;
  amount: number;
  strong?: boolean;
}) {
  return (
    <div
      className={
        strong
          ? 'flex justify-between border-t border-border pt-2 font-bold'
          : 'flex justify-between'
      }
    >
      <dt>{label}</dt>
      <dd>{formatMoney(amount)}</dd>
    </div>
  );
}
