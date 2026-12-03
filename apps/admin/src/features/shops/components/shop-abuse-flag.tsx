import Link from 'next/link';

import { Badge } from '@dakly/ui/badge';

export function ShopAbuseFlag({ storeId, count }: { storeId: string; count?: number }) {
  if (count === undefined) return null;
  if (count === 0) return <span className="text-sm text-text-muted">No open reports</span>;
  return (
    <Link
      href={`/abuse-reports?storeId=${storeId}`}
      className="inline-flex min-h-10 items-center rounded-sm focus-visible:outline-focus"
    >
      <Badge variant="warning">
        {count} open {count === 1 ? 'report' : 'reports'}
      </Badge>
    </Link>
  );
}
