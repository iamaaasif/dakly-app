'use client';
import { useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';

import type { AdminShopDetail } from '@dakly/contracts/admin-shops';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import type { ShopDangerZoneAccess } from '../shop-danger-zone-access';
import { ShopDangerZone } from './shop-danger-zone';
import { ShopOverview } from './shop-overview';

type ShopDetailTabsProps = {
  shop: AdminShopDetail;
  tab?: string;
  billing: ReactNode;
  credits: ReactNode;
  refunds: ReactNode;
  dangerAccess: ShopDangerZoneAccess;
};

export function ShopDetailTabs({
  shop,
  tab,
  billing,
  credits,
  refunds,
  dangerAccess,
}: ShopDetailTabsProps) {
  const searchParams = useSearchParams();
  const requested = searchParams ? searchParams.get('tab') : tab;
  const activeTab =
    requested === 'billing' && billing ? 'billing' : visibleShopTab(requested, credits, refunds);
  return (
    <Tabs value={activeTab} onValueChange={changeShopTab}>
      <TabsList className="flex-wrap">
        <TabsTrigger value="overview" className="px-2 sm:px-3">
          Overview
        </TabsTrigger>
        {billing ? (
          <TabsTrigger value="billing" className="px-2 sm:px-3">
            Billing
          </TabsTrigger>
        ) : null}
        {credits ? (
          <TabsTrigger value="credits" className="px-2 sm:px-3">
            Credits
          </TabsTrigger>
        ) : null}
        {refunds ? (
          <TabsTrigger value="refunds" className="px-2 sm:px-3">
            Refunds
          </TabsTrigger>
        ) : null}
        <TabsTrigger value="danger-zone" className="px-2 sm:px-3">
          Danger zone
        </TabsTrigger>
      </TabsList>
      <TabsContent value="overview">
        <ShopOverview shop={shop} />
      </TabsContent>
      {billing ? <TabsContent value="billing">{billing}</TabsContent> : null}
      {credits ? <TabsContent value="credits">{credits}</TabsContent> : null}
      {refunds ? <TabsContent value="refunds">{refunds}</TabsContent> : null}
      <TabsContent value="danger-zone">
        <ShopDangerZone key={shop.storeId} shop={shop} access={dangerAccess} />
      </TabsContent>
    </Tabs>
  );
}

function visibleShopTab(tab: string | null | undefined, credits: ReactNode, refunds: ReactNode) {
  if (tab === 'danger-zone' || (tab === 'credits' && credits) || (tab === 'refunds' && refunds)) {
    return tab;
  }
  return 'overview';
}

function changeShopTab(tab: string) {
  const url = new URL(window.location.href);
  if (tab !== 'billing') {
    url.searchParams.delete('invoiceCursor');
    url.searchParams.delete('paymentCursor');
  }
  if (tab === 'overview') url.searchParams.delete('tab');
  else url.searchParams.set('tab', tab);
  if (url.href !== window.location.href) window.history.pushState(null, '', url);
}
