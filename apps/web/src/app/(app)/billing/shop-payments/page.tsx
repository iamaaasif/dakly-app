import { ShopNagadSettings } from '@/features/billing/components/shop-nagad-settings';
import { requireSession } from '@/lib/require-session';

export default async function ShopPaymentsPage() {
  const session = await requireSession();
  if (!session.currentStore?.canViewBilling)
    return (
      <p role="status" className="p-6">
        You do not have billing access in this shop.
      </p>
    );
  return <ShopNagadSettings />;
}
