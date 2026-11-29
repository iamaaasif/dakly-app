import { UsageScreen } from '@/features/billing/components/usage-screen';
import { requireSession } from '@/lib/require-session';

export default async function UsagePage() {
  const session = await requireSession();
  if (!session.currentStore?.canViewBilling)
    return (
      <p role="status" className="p-6">
        You do not have billing access in this shop.
      </p>
    );
  return <UsageScreen />;
}
