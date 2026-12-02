import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, gte, isNotNull, sql } from 'drizzle-orm';

import type { CampaignRecommendedTimeQuery } from '@dakly/contracts/campaigns';
import { campaignRecipients, campaigns } from '@dakly/db/schema/campaigns';

import { TenantDatabase } from '../platform/database/tenant-database';

export type EngagementSlot = { weekday: number; hour: number; events: number };

@Injectable()
export class CampaignEngagementRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // Counts receipts of campaigns that started since `since`, by the shop's weekday (0 is Sunday)
  // and hour. Dhaka has no daylight saving, so one zone name is exact.
  slots(
    storeId: string,
    channel: CampaignRecommendedTimeQuery['channel'],
    receipt: 'read' | 'delivered',
    since: Date,
  ): Promise<EngagementSlot[]> {
    const at = receipt === 'read' ? campaignRecipients.readAt : campaignRecipients.deliveredAt;
    const weekday = sql<number>`extract(dow from ${at} at time zone 'Asia/Dhaka')::int`;
    const hour = sql<number>`extract(hour from ${at} at time zone 'Asia/Dhaka')::int`;
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({ weekday, hour, events: count() })
        .from(campaignRecipients)
        .innerJoin(
          campaigns,
          and(
            eq(campaigns.storeId, campaignRecipients.storeId),
            eq(campaigns.id, campaignRecipients.campaignId),
          ),
        )
        .where(
          and(
            eq(campaignRecipients.storeId, storeId),
            eq(campaigns.channel, channel),
            gte(campaigns.startedAt, since),
            isNotNull(at),
          ),
        )
        .groupBy(weekday, hour),
    );
  }
}
