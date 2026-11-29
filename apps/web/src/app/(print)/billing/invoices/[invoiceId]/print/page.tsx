import { InvoicePrintScreen } from '@/features/billing/components/invoice-print-screen';
import { requireSession } from '@/lib/require-session';

export default async function InvoicePrintPage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const session = await requireSession();
  if (!session.currentStore?.canViewBilling)
    return (
      <p role="status" className="p-6">
        You do not have billing access in this shop.
      </p>
    );
  const { invoiceId } = await params;
  return <InvoicePrintScreen invoiceId={invoiceId} />;
}
