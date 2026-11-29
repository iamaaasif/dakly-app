import { RefundsPanel } from '@/features/refunds/components/refunds-panel';
import { ShopDetailScreen } from '@/features/shops/components/shop-detail-screen';
import { WalletCreditForm } from '@/features/wallet-credits/components/wallet-credit-form';
import { requireStaff } from '@/lib/require-staff';

const creditRoles = ['super_admin', 'support'];
const refundRoles = ['super_admin', 'finance'];

export default async function Page({ params }: { params: Promise<{ storeId: string }> }) {
  const staff = await requireStaff();
  const { storeId } = await params;
  const credits = creditRoles.includes(staff.role) ? <WalletCreditForm storeId={storeId} /> : null;
  const refunds = refundRoles.includes(staff.role) ? <RefundsPanel storeId={storeId} /> : null;
  return <ShopDetailScreen storeId={storeId} credits={credits} refunds={refunds} />;
}
