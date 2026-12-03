'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import {
  abuseReportListQuerySchema,
  type AbuseReportResponse,
} from '@dakly/contracts/abuse-reports';

import { AbuseFilters } from './abuse-filters';
import { AbuseQueueResults } from './abuse-queue-results';
import { ResolveReportDialog } from './resolve-report-dialog';

export function AbuseQueue() {
  const params = new URLSearchParams(Object.fromEntries(useSearchParams()));
  const query = reportQuery(params);
  const [selected, setSelected] = useState<AbuseReportResponse | null>(null);
  const [notice, setNotice] = useState('');
  const title = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (notice) title.current?.focus();
  }, [notice]);

  function changePage(cursor: string | null) {
    const next = new URLSearchParams(params);
    if (cursor) next.set('cursor', cursor);
    else next.delete('cursor');
    changeQueueUrl(next);
  }

  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4">
      <Link href="/" className="inline-flex min-h-10 items-center text-action underline">
        Staff home
      </Link>
      <h1 ref={title} tabIndex={-1} className="text-xl font-semibold">
        Abuse reports
      </h1>
      <AbuseFilters key={params.toString()} params={params} onChange={changeQueueUrl} />
      <p role="status" className={notice ? 'text-success' : 'sr-only'}>
        {notice}
      </p>
      {query === null ? (
        <p role="alert" className="text-danger">
          Check the filters, including the shop ID, or reset them.
        </p>
      ) : (
        <AbuseQueueResults
          query={query}
          laterPage={params.has('cursor')}
          onPageChange={changePage}
          onResolve={(report) => {
            setNotice('');
            setSelected(report);
          }}
        />
      )}
      {selected ? (
        <ResolveReportDialog
          report={selected}
          onClose={(closedElsewhere) => {
            setSelected(null);
            if (closedElsewhere) setNotice('Another reviewer resolved this report.');
          }}
          onSaved={() => {
            setSelected(null);
            setNotice('Report resolved.');
          }}
        />
      ) : null}
    </main>
  );
}

function reportQuery(params: URLSearchParams) {
  const query = new URLSearchParams(params);
  if (query.get('status') === 'all') query.delete('status');
  else if (!query.has('status')) query.set('status', 'open');
  const result = abuseReportListQuerySchema.safeParse(Object.fromEntries(query));
  return result.success ? query.toString() : null;
}

function changeQueueUrl(params: URLSearchParams) {
  const url = new URL(window.location.href);
  url.search = params.toString();
  if (url.href !== window.location.href) window.history.pushState(null, '', url);
}
