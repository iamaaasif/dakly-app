import { Download } from 'lucide-react';

import type { InvoiceSummary } from '@dakly/contracts/billing';
import { formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import { invoicePaymentDetails, invoicePeriod } from './payment-history';
import { formatLongDate } from '@/lib/format-date';

const statusLabels = { paid: 'Paid', open: 'Open', void: 'Void' } as const;

export function InvoiceList({ invoices }: { invoices: InvoiceSummary[] }) {
  return (
    <>
      <ul aria-label="Invoices" className="space-y-3 @min-[40rem]/invoices:hidden">
        {invoices.map((invoice) => (
          <li
            key={invoice.id}
            className="min-w-0 space-y-3 rounded-md border border-border p-3 text-sm wrap-anywhere"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-semibold">{invoice.number}</p>
              <Badge variant={invoice.status === 'paid' ? 'success' : 'neutral'}>
                {statusLabels[invoice.status]}
              </Badge>
            </div>
            <p className="text-xs text-text-muted">{formatLongDate(invoice.issuedAt)}</p>
            <InvoiceDetails invoice={invoice} />
            <dl className="space-y-1 tabular-nums">
              <div className="flex flex-wrap justify-between gap-x-3">
                <dt>Amount</dt>
                <dd className="font-semibold">{formatMoney(invoice.totalPoisha)}</dd>
              </div>
              {invoice.vatPoisha > 0 && (
                <div className="flex flex-wrap justify-between gap-x-3 text-text-muted">
                  <dt>VAT</dt>
                  <dd>{formatMoney(invoice.vatPoisha)}</dd>
                </div>
              )}
            </dl>
            <InvoiceDownload invoice={invoice} />
          </li>
        ))}
      </ul>
      <InvoiceTable invoices={invoices} />
    </>
  );
}

function InvoiceTable({ invoices }: { invoices: InvoiceSummary[] }) {
  const hasVat = invoices.some(({ vatPoisha }) => vatPoisha > 0);
  return (
    <Table containerClassName="hidden @min-[40rem]/invoices:block">
      <TableHeader>
        <TableRow>
          <TableHead>Invoice</TableHead>
          <TableHead>Date</TableHead>
          <TableHead>Item</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          {hasVat && <TableHead className="text-right">VAT</TableHead>}
          <TableHead>Status</TableHead>
          <TableHead>
            <span className="sr-only">PDF</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {invoices.map((invoice) => (
          <TableRow key={invoice.id}>
            <TableCell className="font-medium">{invoice.number}</TableCell>
            <TableCell>{formatLongDate(invoice.issuedAt)}</TableCell>
            <TableCell>
              <InvoiceDetails invoice={invoice} />
            </TableCell>
            <TableCell className="text-right">{formatMoney(invoice.totalPoisha)}</TableCell>
            {hasVat && (
              <TableCell className="text-right">
                {invoice.vatPoisha > 0 ? formatMoney(invoice.vatPoisha) : '—'}
              </TableCell>
            )}
            <TableCell>
              <Badge variant={invoice.status === 'paid' ? 'success' : 'neutral'}>
                {statusLabels[invoice.status]}
              </Badge>
            </TableCell>
            <TableCell>
              <InvoiceDownload invoice={invoice} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function InvoiceDetails({ invoice }: { invoice: InvoiceSummary }) {
  const details = [invoicePeriod(invoice), ...invoicePaymentDetails(invoice)].filter(Boolean);
  return (
    <div>
      <p>{invoice.description}</p>
      {details.length > 0 && <p className="text-xs text-text-muted">{details.join(' · ')}</p>}
    </div>
  );
}

function InvoiceDownload({ invoice }: { invoice: InvoiceSummary }) {
  return (
    <a
      href={`/billing/invoices/${invoice.id}/print#print`}
      target="_blank"
      rel="noreferrer"
      aria-label={`Download invoice ${invoice.number}`}
      className="inline-flex min-h-10 min-w-10 items-center gap-1 text-action hover:underline focus-visible:outline-2 focus-visible:outline-focus"
    >
      <Download size={16} aria-hidden="true" />
      PDF
    </a>
  );
}
