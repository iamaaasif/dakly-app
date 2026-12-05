'use client';
import { LifeBuoy } from 'lucide-react';
import { useSearchParams, useRouter } from 'next/navigation';

import { Button } from '@dakly/ui/button';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';

import { useOwnerSupport } from '../api/owner-requests';
import { OwnerRequest } from './owner-request';
import { BanglaLine } from '@/components/bangla-line';

export function OwnerSupport() {
  const params = useSearchParams();
  const router = useRouter();
  const list = useOwnerSupport(params.get('before') ?? '');
  return (
    <main className="mx-auto max-w-2xl space-y-5 p-4">
      <h1 className="text-xl font-semibold">Support access</h1>
      <p>
        Only the current Owner can approve, deny or end support access. Approval requires the code
        sent to your verified email.
      </p>
      <Button onClick={() => list.refetch()}>Refresh requests</Button>
      {list.isPending ? <p role="status">Loading requests…</p> : null}
      {list.error ? (
        <QueryError
          message={list.error.message}
          onRetry={() => void list.refetch()}
          retryLabel="Retry requests"
        />
      ) : null}
      {list.data?.items.length === 0 ? (
        <EmptyState
          icon={LifeBuoy}
          title="No support requests"
          description={
            <>
              When Dakly support asks to open your shop, the request shows here.
              <BanglaLine>
                ডাকলি সাপোর্ট আপনার শপ দেখার অনুমতি চাইলে অনুরোধটি এখানে দেখা যাবে।
              </BanglaLine>
            </>
          }
        />
      ) : null}
      {list.data?.nextCursor ? (
        <Button onClick={() => router.push(`/support-access?before=${list.data!.nextCursor!}`)}>
          Next page
        </Button>
      ) : null}
      {list.data?.items.map((grant) => (
        <OwnerRequest key={grant.id} grant={grant} />
      ))}
    </main>
  );
}
