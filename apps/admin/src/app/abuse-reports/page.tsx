import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { abuseReportReviewRoles } from '@dakly/contracts/admin';

import { AbuseQueue } from '@/features/abuse-reports/components/abuse-queue';
import { requireStaff } from '@/lib/require-staff';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

export default async function Page() {
  const staff = await requireStaff();
  if (!abuseReportReviewRoles.includes(staff.role)) redirect('/shops');
  return (
    <Suspense fallback={<ListSkeleton label="Loading abuse reports…" />}>
      <AbuseQueue />
    </Suspense>
  );
}
