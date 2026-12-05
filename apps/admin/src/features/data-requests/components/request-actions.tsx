'use client';
import type { AdminDataRequest } from '@dakly/contracts/data-requests';

import { ClaimForm } from './claim-form';
import { CompleteForm } from './complete-form';

type Props = { request: AdminDataRequest; staffId: string; role: string };

export function RequestActions({ request, staffId, role }: Props) {
  if (request.status === 'open') return <ClaimForm requestId={request.id} />;
  if (request.status !== 'in_progress') return null;
  if (request.handledByStaffId !== staffId)
    return <p className="text-text-muted">Another staff member has claimed this request.</p>;
  return (
    <>
      {request.kind === 'store_delete' && role !== 'super_admin' ? (
        <p role="status">Only a super admin can complete a store deletion. You can reject it.</p>
      ) : null}
      <CompleteForm
        request={request}
        canComplete={request.kind !== 'store_delete' || role === 'super_admin'}
      />
    </>
  );
}
