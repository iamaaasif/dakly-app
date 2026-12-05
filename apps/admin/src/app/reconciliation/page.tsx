import { Suspense } from 'react';

import { MatchedLines } from './matched-lines';
import { ReconciliationScreen } from '@/features/reconciliation/components/reconciliation-screen';
import { requireStaff } from '@/lib/require-staff';
import { StaffPageSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  const staff = await requireStaff();
  return (
    <Suspense fallback={<StaffPageSkeleton label="Loading the reconciliation queue…" />}>
      <ReconciliationScreen role={staff.role}>
        <MatchedLines />
      </ReconciliationScreen>
    </Suspense>
  );
}
