'use client';
import { useSearchParams, useRouter } from 'next/navigation';

import { type StaffAuditSearch } from '@dakly/contracts/staff-audit';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';

import { useAudit } from '../api/audit';
import { AuditExport } from './audit-export';
import { AuditFilters } from './audit-filters';
import { StaffPage } from '@/platform/layout/staff-page';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

export function AuditScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const list = useAudit(params.toString());
  return (
    <StaffPage title="Staff audit history" width="medium">
      <AuditFilters />
      <AuditExport filter={searchFilter(params)} />
      {list.isPending ? <ListSkeleton label="Loading audit history…" /> : null}
      {list.error ? (
        <QueryError message={list.error.message} onRetry={() => void list.refetch()} />
      ) : null}
      {list.data?.rows.length === 0 ? <p>No matching audit entries.</p> : null}
      {list.data?.rows.map((row) => (
        <Card key={row.id}>
          <p className="font-semibold">{row.action}</p>
          <p>{row.createdAt}</p>
          <p>Actor: {row.staffUserId ?? row.actorUserId ?? row.operatorIdentity}</p>
          <p>Shop: {row.storeId ?? 'No shop'}</p>
          <p>{row.reason}</p>
          <pre className="overflow-auto text-sm break-all whitespace-pre-wrap">
            {JSON.stringify(row.actionDetails)}
          </pre>
        </Card>
      ))}
      {list.data?.cursor ? (
        <Button
          onClick={() => {
            const query = new URLSearchParams(params);
            query.set('cursor', list.data!.cursor!);
            router.push(`/audit?${query}`);
          }}
        >
          Next page
        </Button>
      ) : null}
    </StaffPage>
  );
}

function searchFilter(params: URLSearchParams): StaffAuditSearch {
  return Object.fromEntries(
    ['action', 'staffUserId', 'storeId', 'from', 'to'].flatMap((key) =>
      params.get(key) ? [[key, params.get(key)!]] : [],
    ),
  );
}
