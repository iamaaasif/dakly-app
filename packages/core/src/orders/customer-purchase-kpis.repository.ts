import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import type { CustomerInsightKpis } from '@dakly/contracts/customer-insights';

import { TenantDatabase } from '../platform/database/tenant-database';
import { NET_SPEND } from './order-reporting.repository';

export type CustomerPurchaseWindow = {
  timeZone: string;
  periodStart: string;
  periodEnd: string;
  sources: readonly string[] | null;
};

@Injectable()
export class CustomerPurchaseKpisRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async customerPurchaseKpis(
    storeId: string,
    window: CustomerPurchaseWindow,
  ): Promise<CustomerInsightKpis> {
    const { timeZone, periodStart, periodEnd, sources } = window;
    const sourceFilter = sources
      ? sql`and source in (${sql.join(
          sources.map((source) => sql`${source}`),
          sql`, `,
        )})`
      : sql``;
    const {
      rows: [kpis],
    } = await this.database.forStore(storeId, (tx) =>
      tx.execute<CustomerInsightKpis>(sql`
        with period_orders as (
          select stage, items_subtotal_poisha, order_discount_poisha,
            delivered_items_subtotal_poisha, delivered_order_discount_poisha,
            cod_amount_poisha, cod_collected_poisha, payment_status, buyer_contact_id,
            (created_at at time zone ${timeZone})::date as day,
            lag((created_at at time zone ${timeZone})::date) over (
              partition by buyer_contact_id order by created_at, id
            ) as previous_day
          from orders
          where store_id = ${storeId} and stage <> 'cancelled'
            and buyer_contact_id is not null ${sourceFilter}
            and created_at >= (${periodStart}::date::timestamp at time zone ${timeZone})
            and created_at < ((${periodEnd}::date + 1)::timestamp at time zone ${timeZone})
        ), buyers as (
          select count(*) as orders, (${NET_SPEND})::numeric as spend,
            percentile_cont(0.5) within group (order by day - previous_day) as gap
          from period_orders group by buyer_contact_id
        )
        select round(100.0 * count(*) filter (where orders >= 2) / nullif(count(*), 0), 1)::float8
            as "repeatPurchasePercent",
          percentile_cont(0.5) within group (order by gap) as "usualGapDays",
          round(avg(spend))::float8 as "averageSpendPoisha"
        from buyers
      `),
    );
    return kpis ?? { repeatPurchasePercent: null, usualGapDays: null, averageSpendPoisha: null };
  }
}
