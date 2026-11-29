'use client';

import { Printer } from 'lucide-react';
import { useRef } from 'react';

import { Button } from '@dakly/ui/button';
import { QueryError } from '@dakly/ui/query-error';

import { useInvoice } from '../api/invoices';
import { InvoiceDocument } from './invoice-document';
import { PrintSession, usePrintWhenReady } from '@/components/print-session';

export function InvoicePrintScreen({ invoiceId }: { invoiceId: string }) {
  return (
    <PrintSession loadingMessage="Loading invoice…">
      <VerifiedInvoice invoiceId={invoiceId} />
    </PrintSession>
  );
}

function VerifiedInvoice({ invoiceId }: { invoiceId: string }) {
  const printed = useRef(false);
  const query = useInvoice(invoiceId);
  usePrintWhenReady(query.isSuccess, printed);
  if (query.error)
    return (
      <main className="p-6">
        <QueryError
          message={query.error.message}
          onRetry={() => void query.refetch()}
          retryLabel="Retry invoice"
        />
      </main>
    );
  if (!query.data)
    return (
      <p role="status" className="p-6">
        Loading invoice…
      </p>
    );
  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-8 print:max-w-none print:p-0">
      <div className="mb-4 flex justify-end print:hidden">
        <Button
          variant="secondary"
          onClick={() => {
            printed.current = true;
            window.print();
          }}
        >
          <Printer size={16} aria-hidden="true" />
          Save as PDF
        </Button>
      </div>
      <InvoiceDocument invoice={query.data} />
    </main>
  );
}
