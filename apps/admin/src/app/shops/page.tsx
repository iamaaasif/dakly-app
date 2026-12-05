import { Suspense } from 'react';

import { abuseReportReviewRoles } from '@dakly/contracts/admin';

import { ShopsScreen } from '@/features/shops/components/shops-screen';
import { requireStaff } from '@/lib/require-staff';
import { StaffPageSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  const staff = await requireStaff();
  return (
    <Suspense fallback={<StaffPageSkeleton label="Loading shops…" />}>
      <ShopsScreen canReviewAbuse={abuseReportReviewRoles.includes(staff.role)} />
    </Suspense>
  );
}
