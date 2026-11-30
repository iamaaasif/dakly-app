import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, ilike } from 'drizzle-orm';

import type { CampaignStatusCountsQuery } from '@dakly/contracts/campaigns';
import { campaigns } from '@dakly/db/schema/campaigns';

import { escapeLike } from '../platform/database/escape-like';
import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class CampaignStatusCountsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // The tab counts ignore the status filter, so each tab shows what it would list.
  countByStatus(storeId: string, { search, channel }: CampaignStatusCountsQuery) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({ status: campaigns.status, total: count() })
        .from(campaigns)
        .where(
          and(
            eq(campaigns.storeId, storeId),
            search ? ilike(campaigns.name, `%${escapeLike(search)}%`) : undefined,
            channel ? eq(campaigns.channel, channel) : undefined,
          ),
        )
        .groupBy(campaigns.status),
    );
  }
}
