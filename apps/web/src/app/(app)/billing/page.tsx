import { BillingScreen } from '@/features/billing/components/billing-screen';
import { requireSession } from '@/lib/require-session';

export default async function BillingPage() {
  const session = await requireSession();
  if (!session.currentStore?.canViewBilling)
    return (
      <p role="status" className="p-6">
        You do not have billing access in this shop.
      </p>
    );
  return <BillingScreen />;
}
