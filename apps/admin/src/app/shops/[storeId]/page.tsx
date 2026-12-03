import { abuseReportFilingRoles, abuseReportReviewRoles } from '@dakly/contracts/admin';

import { FileReportButton } from '@/features/abuse-reports/components/file-report-button';
import { RefundsPanel } from '@/features/refunds/components/refunds-panel';
import { ReopenPanel } from '@/features/shops/components/reopen-panel';
import { ShopDetailScreen } from '@/features/shops/components/shop-detail-screen';
import { shopDangerZoneAccess } from '@/features/shops/shop-danger-zone-access';
import { WalletCreditForm } from '@/features/wallet-credits/components/wallet-credit-form';
import { requireStaff } from '@/lib/require-staff';

const creditRoles = ['super_admin', 'support'];
const refundRoles = ['super_admin', 'finance'];
const reopenRoles = ['super_admin', 'support'];

type PageProps = {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ tab?: string }>;
};

export default async function Page({ params, searchParams }: PageProps) {
  const staff = await requireStaff();
  const { storeId } = await params;
  const { tab } = await searchParams;
  const credits = creditRoles.includes(staff.role) ? <WalletCreditForm storeId={storeId} /> : null;
  const refunds = refundRoles.includes(staff.role) ? <RefundsPanel storeId={storeId} /> : null;
  const reopen = reopenRoles.includes(staff.role) ? <ReopenPanel storeId={storeId} /> : null;
  return (
    <ShopDetailScreen
      storeId={storeId}
      tab={tab}
      credits={credits}
      refunds={refunds}
      reopen={reopen}
      fileReport={
        abuseReportFilingRoles.includes(staff.role) ? <FileReportButton storeId={storeId} /> : null
      }
      canReviewAbuse={abuseReportReviewRoles.includes(staff.role)}
      dangerAccess={shopDangerZoneAccess(staff.role)}
    />
  );
}
