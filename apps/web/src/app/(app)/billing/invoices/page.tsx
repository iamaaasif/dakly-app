import { InvoicesScreen } from '@/features/billing/components/invoices-screen';
import { BillingInformation } from '@/features/settings/components/billing-information';
import { requireSession } from '@/lib/require-session';

export default async function InvoicesPage() {
  const session = await requireSession();
  if (!session.currentStore?.canViewBilling)
    return (
      <p role="status" className="p-6">
        You do not have billing access in this shop.
      </p>
    );
  const { canViewStoreSettings, canEditStoreSettings } = session.currentStore;
  return (
    <InvoicesScreen
      billingInformation={
        canViewStoreSettings && <BillingInformation editable={canEditStoreSettings} />
      }
    />
  );
}
