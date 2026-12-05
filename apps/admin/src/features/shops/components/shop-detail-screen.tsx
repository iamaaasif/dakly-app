'use client';
import type { ReactNode } from 'react';

import { Button } from '@dakly/ui/button';

import { useShop } from '../api/shops';
import type { ShopDangerZoneAccess } from '../shop-danger-zone-access';
import { ShopAbuseFlag } from './shop-abuse-flag';
import { ShopDetailTabs } from './shop-detail-tabs';
import { ShopStatus } from './shop-status';
import { ShopSuspensionBanner } from './shop-suspension-banner';
import { formatDate } from '@/lib/format-date';
import { BackLink } from '@/platform/layout/staff-page';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

type Props = {
  storeId: string;
  tab?: string;
  billing: ReactNode;
  credits: ReactNode;
  refunds: ReactNode;
  reopen: ReactNode;
  fileReport: ReactNode;
  canReviewAbuse: boolean;
  dangerAccess: ShopDangerZoneAccess;
};
export function ShopDetailScreen({
  storeId,
  tab,
  billing,
  credits,
  refunds,
  reopen,
  fileReport,
  canReviewAbuse,
  dangerAccess,
}: Props) {
  const { data: shop, error, isPending, isFetching, refetch } = useShop(storeId, canReviewAbuse);
  return (
    <main className="mx-auto max-w-4xl space-y-5 px-4 py-4 md:px-6 md:py-8 max-sm:[&_button:not([role=checkbox]):not([role=switch])]:min-h-11">
      <BackLink href="/shops">All shops</BackLink>
      {isPending ? <ListSkeleton label="Loading shop…" /> : null}
      {error ? (
        <div className="space-y-2">
          <p role="alert">{error.message}</p>
          <Button variant="secondary" loading={isFetching} onClick={() => refetch()}>
            Retry shop
          </Button>
        </div>
      ) : null}
      {shop && !error ? (
        <>
          <header className="space-y-1">
            <h1 className="text-page font-bold tracking-tight">{shop.name}</h1>
            <p className="flex flex-wrap items-center gap-2">
              <ShopStatus status={shop.status} />
              <span className="text-text-muted">Signed up {formatDate(shop.createdAt)}</span>
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden">
              {canReviewAbuse ? (
                <ShopAbuseFlag storeId={shop.storeId} count={shop.openAbuseReports} />
              ) : null}
              {fileReport}
            </div>
          </header>
          {shop.status === 'suspended' ? (
            <ShopSuspensionBanner reason={shop.suspendedReason} />
          ) : null}
          {shop.status === 'closing' ? reopen : null}
          <ShopDetailTabs {...{ shop, tab, billing, credits, refunds, dangerAccess }} />
        </>
      ) : null}
    </main>
  );
}
