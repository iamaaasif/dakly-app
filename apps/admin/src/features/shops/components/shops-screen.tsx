'use client';
import { useRouter, useSearchParams } from 'next/navigation';

import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';

import { useShops } from '../api/shops';
import { ShopFilters } from './shop-filters';
import { ShopCards, ShopsTable } from './shops-table';
import { StaffPage } from '@/platform/layout/staff-page';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

export function ShopsScreen({ canReviewAbuse }: { canReviewAbuse: boolean }) {
  const params = useSearchParams();
  const router = useRouter();
  const shops = useShops(params.toString(), canReviewAbuse);
  const nextCursor = shops.data?.cursor;
  return (
    <StaffPage title="Shops" width="wide">
      <Card>
        <ShopFilters />
      </Card>
      {shops.isPending ? <ListSkeleton label="Loading shops…" /> : null}
      {shops.error ? (
        <QueryError message={shops.error.message} onRetry={() => void shops.refetch()} />
      ) : null}
      {shops.data?.rows.length === 0 ? (
        <Card className="p-6 text-center text-text-muted">No shops match these filters.</Card>
      ) : null}
      {shops.data?.rows.length ? (
        <>
          <div className="hidden md:block">
            <ShopsTable rows={shops.data.rows} canReviewAbuse={canReviewAbuse} />
          </div>
          <div className="md:hidden">
            <ShopCards rows={shops.data.rows} canReviewAbuse={canReviewAbuse} />
          </div>
        </>
      ) : null}
      {nextCursor ? (
        <Button
          onClick={() => {
            const query = new URLSearchParams(params);
            query.set('cursor', nextCursor);
            router.push(`/shops?${query}`);
          }}
        >
          Next page
        </Button>
      ) : null}
    </StaffPage>
  );
}
