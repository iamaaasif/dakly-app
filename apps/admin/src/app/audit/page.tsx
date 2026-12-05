import { Suspense } from 'react';

import { AuditScreen } from '@/features/audit/components/audit-screen';
import { requireStaff } from '@/lib/require-staff';
import { StaffPageSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  await requireStaff();
  return (
    <Suspense fallback={<StaffPageSkeleton label="Loading audit…" />}>
      <AuditScreen />
    </Suspense>
  );
}
