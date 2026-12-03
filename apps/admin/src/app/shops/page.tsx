import { Suspense } from 'react';

import { abuseReportReviewRoles } from '@dakly/contracts/admin';

import { ShopsScreen } from '@/features/shops/components/shops-screen';
import { requireStaff } from '@/lib/require-staff';

export default async function Page() {
  const staff = await requireStaff();
  return (
    <Suspense fallback={<p>Loading shops…</p>}>
      <ShopsScreen canReviewAbuse={abuseReportReviewRoles.includes(staff.role)} />
    </Suspense>
  );
}
