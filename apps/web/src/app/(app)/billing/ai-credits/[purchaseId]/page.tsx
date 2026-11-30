import { notFound } from 'next/navigation';
import { z } from 'zod';

import { CreditPurchaseScreen } from '@/features/billing/components/credit-purchase-screen';
import { requireSession } from '@/lib/require-session';

export default async function CreditPurchasePage({
  params,
}: {
  params: Promise<{ purchaseId: string }>;
}) {
  const session = await requireSession();
  if (!session.currentStore?.canViewBilling)
    return (
      <p role="status" className="p-6">
        You do not have billing access in this shop.
      </p>
    );
  const parsed = z.uuid().safeParse((await params).purchaseId);
  if (!parsed.success) notFound();
  return <CreditPurchaseScreen purchaseId={parsed.data} />;
}
