'use client';
import Link from 'next/link';

import type { AdminDataRequest } from '@dakly/contracts/data-requests';
import { Badge, type BadgeProps } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';

import { RequestActions } from './request-actions';
import { formatDate } from '@/lib/format-date';

const kindLabels = {
  store_export: 'Export all store data',
  store_delete: 'Delete the store',
  contact_delete: 'Delete a customer',
} as const;
const statusLabels = {
  open: 'Open',
  in_progress: 'In progress',
  done: 'Done',
  rejected: 'Rejected',
} as const;
const statusVariants: Record<AdminDataRequest['status'], NonNullable<BadgeProps['variant']>> = {
  open: 'warning',
  in_progress: 'info',
  done: 'success',
  rejected: 'neutral',
};

type Props = { request: AdminDataRequest; staffId: string; role: string };

export function RequestCard({ request, staffId, role }: Props) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">{kindLabels[request.kind]}</h2>
        <Badge variant={statusVariants[request.status]}>{statusLabels[request.status]}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-1">
        <dt className="text-text-muted">Shop</dt>
        <dd>
          <Link href={`/shops/${request.storeId}`} className="text-action underline">
            {request.storeName}
          </Link>
        </dd>
        <dt className="text-text-muted">Asked</dt>
        <dd>{formatDate(request.createdAt)}</dd>
        <dt className="text-text-muted">Answer by</dt>
        <dd>{formatDate(request.dueAt)}</dd>
      </dl>
      {request.identityEvidence ? <p>Identity check: {request.identityEvidence}</p> : null}
      {request.retentionException ? <p>Kept by law: {request.retentionException}</p> : null}
      {request.completionProof ? <p>Proof: {request.completionProof}</p> : null}
      {request.note ? <p className="text-text-muted">Reason: {request.note}</p> : null}
      <RequestActions request={request} staffId={staffId} role={role} />
    </Card>
  );
}
