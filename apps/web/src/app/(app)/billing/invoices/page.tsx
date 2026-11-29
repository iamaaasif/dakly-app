import { InvoicesScreen } from '@/features/billing/components/invoices-screen';
import { requireSession } from '@/lib/require-session';

export default async function InvoicesPage() {
  const session = await requireSession();
  if (!session.currentStore?.canViewBilling)
    return (
      <p role="status" className="p-6">
        You do not have billing access in this shop.
      </p>
    );
  return <InvoicesScreen />;
}
