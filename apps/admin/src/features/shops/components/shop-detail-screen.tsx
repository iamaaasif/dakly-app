'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import { useShop } from '../api/shops';
import { ShopOverview } from './shop-overview';
import { ShopStatus } from './shop-status';
import { formatDate } from '@/lib/format-date';

// AI and the danger zone add tabs here (ADM-5, ADM-7).
// `refunds` is the refund panel, passed in by the page for roles that may use it.
export function ShopDetailScreen({ storeId, refunds }: { storeId: string; refunds: ReactNode }) {
  const { data: shop, error, isPending } = useShop(storeId);
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4">
      <Link href="/shops" className="text-action underline">
        All shops
      </Link>
      {isPending ? <p role="status">Loading shop…</p> : null}
      {error ? <p role="alert">{error.message}</p> : null}
      {shop ? (
        <>
          <header className="space-y-1">
            <h1 className="text-xl font-semibold">{shop.name}</h1>
            <p className="flex flex-wrap items-center gap-2">
              <ShopStatus status={shop.status} />
              <span className="text-muted">Signed up {formatDate(shop.createdAt)}</span>
            </p>
            {shop.suspendedReason ? <p role="status">Suspended: {shop.suspendedReason}</p> : null}
          </header>
          <Tabs defaultValue="overview">
            <TabsList>
              <TabsTrigger value="overview">Overview</TabsTrigger>
              {refunds ? <TabsTrigger value="refunds">Refunds</TabsTrigger> : null}
            </TabsList>
            <TabsContent value="overview">
              <ShopOverview shop={shop} />
            </TabsContent>
            {refunds ? <TabsContent value="refunds">{refunds}</TabsContent> : null}
          </Tabs>
        </>
      ) : null}
    </main>
  );
}
