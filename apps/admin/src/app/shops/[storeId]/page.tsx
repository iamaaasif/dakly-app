import { ShopDetailScreen } from '@/features/shops/components/shop-detail-screen';
import { WalletCreditForm } from '@/features/wallet-credits/components/wallet-credit-form';
import { requireStaff } from '@/lib/require-staff';

const creditRoles = ['super_admin', 'support'];

export default async function Page({ params }: { params: Promise<{ storeId: string }> }) {
  const staff = await requireStaff();
  const { storeId } = await params;
  const credits = creditRoles.includes(staff.role) ? <WalletCreditForm storeId={storeId} /> : null;
  return <ShopDetailScreen storeId={storeId} credits={credits} />;
}
