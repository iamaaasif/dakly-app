import { PlansScreen } from '@/features/billing/components/plans-screen';
import { requireSession } from '@/lib/require-session';

export default async function PlansPage() {
  const session = await requireSession();
  if (!session.currentStore?.canViewBilling)
    return (
      <p role="status" className="p-6">
        You do not have billing access in this shop.
      </p>
    );
  return <PlansScreen />;
}
