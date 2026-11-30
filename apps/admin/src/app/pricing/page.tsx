import { Suspense } from 'react';

import { PricingScreen } from '@/features/pricing/components/pricing-screen';
import { requireStaff } from '@/lib/require-staff';

export default async function Page() {
  await requireStaff();
  return (
    <Suspense fallback={<p>Loading pricing…</p>}>
      <PricingScreen />
    </Suspense>
  );
}
