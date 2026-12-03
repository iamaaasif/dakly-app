import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, sql, type SQL } from 'drizzle-orm';

import type { customerInsightSources } from '@dakly/contracts/contacts';
import type { InsightFigures } from '@dakly/contracts/customer-insights';
import { customerInsights } from '@dakly/db/schema/customer-insights';

import { TenantDatabase } from '../platform/database/tenant-database';
import { DAY_MS } from '../platform/time';

type InsightSource = (typeof customerInsightSources)[number];

export type InsightWindow = {
  timeZone: string;
  periodStart: string;
  periodEnd: string;
  // Orders with this source only; null counts every source.
  sources: readonly string[] | null;
};

type FiguresOf<Kind extends InsightFigures['kind']> = Omit<
  Extract<InsightFigures, { kind: Kind }>,
  'kind'
>;

const COHORT_DAYS = 90;
const NEXT_WEEKS = 4;
const REORDER_MARGIN_DAYS = 5;
const EVENING_FROM_HOUR = 17;
const EVENING_TO_HOUR = 22;
const TOP_SLOTS = 2;
const TOP_ROWS = 6;
const MIN_COHORT_CUSTOMERS = 5;

// Every figure counts orders that are not cancelled and have a buyer, read through one
// window so all five cards describe the same orders.
function placedOrders({ timeZone, periodEnd, sources }: InsightWindow, storeId: string): SQL {
  const sourceFilter = sources
    ? sql`and source in (${sql.join(
        sources.map((source) => sql`${source}`),
        sql`, `,
      )})`
    : sql``;
  return sql`placed as (
    select id, buyer_contact_id, created_at, recipient_district
    from orders
    where store_id = ${storeId} and stage <> 'cancelled' ${sourceFilter}
      and created_at < ((${periodEnd}::date + 1)::timestamp at time zone ${timeZone})
  )`;
}

function periodStartAt({ timeZone, periodStart }: InsightWindow): SQL {
  return sql`(${periodStart}::date::timestamp at time zone ${timeZone})`;
}

function expectedReorders(window: InsightWindow, storeId: string) {
  return sql`${placedOrders(window, storeId)}, gaps as (
    select buyer_contact_id, created_at,
      extract(epoch from created_at - lag(created_at) over customer) / 86400 as gap_days
    from placed where buyer_contact_id is not null
    window customer as (partition by buyer_contact_id order by created_at, id)
  ), usual as (
    select buyer_contact_id, percentile_cont(0.5) within group (order by gap_days) as gap_days,
      max(created_at) as last_at
    from gaps where gap_days is not null group by buyer_contact_id
  ), expected as (
    select buyer_contact_id, ${window.periodEnd}::date as day,
      (last_at at time zone ${window.timeZone})::date + round(gap_days)::int as due_day
    from usual
  )`;
}

@Injectable()
export class CustomerInsightsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async ordersInPeriod(storeId: string, window: InsightWindow) {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ total: number }>(sql`
        with ${placedOrders(window, storeId)}
        select count(*)::int as total from placed where created_at >= ${periodStartAt(window)}`),
    );
    return rows[0]?.total ?? 0;
  }

  // Customers whose first order fell in the 90 days before the period; a cohort needs its own
  // 90 days to have passed before "bought again" means anything.
  async firstProductRegulars(
    storeId: string,
    window: InsightWindow,
  ): Promise<FiguresOf<'first_product_regulars'>> {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ categoryName: string; customers: number; boughtAgain: number }>(sql`
        with ${placedOrders(window, storeId)}, ordered as (
          select id, buyer_contact_id, created_at,
            row_number() over customer as position,
            lead(created_at) over customer as next_at
          from placed where buyer_contact_id is not null
          window customer as (partition by buyer_contact_id order by created_at, id)
        ), cohort as (
          select * from ordered
          where position = 1
            and created_at >= ${periodStartAt(window)} - make_interval(days => ${COHORT_DAYS * 2}::int)
            and created_at < ${periodStartAt(window)} - make_interval(days => ${COHORT_DAYS}::int)
        ), main_item as (
          select distinct on (c.id) c.id as order_id, c.next_at, c.created_at,
            coalesce(pc.name, 'Other') as category_name
          from cohort c
          join order_items oi on oi.store_id = ${storeId} and oi.order_id = c.id
          join product_variants pv on pv.store_id = ${storeId} and pv.id = oi.variant_id
          join products p on p.store_id = ${storeId} and p.id = pv.product_id
          left join product_categories pc on pc.store_id = ${storeId} and pc.id = p.category_id
          order by c.id, oi.quantity * oi.unit_price_poisha desc, oi.id
        )
        select category_name as "categoryName", count(*)::int as customers,
          count(*) filter (
            where next_at <= created_at + make_interval(days => ${COHORT_DAYS}::int)
          )::int as "boughtAgain"
        from main_item group by category_name
        having count(*) >= ${MIN_COHORT_CUSTOMERS}::int
        order by customers desc, category_name limit ${TOP_ROWS}::int`),
    );
    return {
      categories: rows.map((row) => ({
        ...row,
        percentBoughtAgain: Math.round((row.boughtAgain / row.customers) * 1000) / 10,
      })),
    };
  }

  // Usual gap is each customer's median days between orders (glossary); due means today is within
  // five days of last order plus that gap.
  async dueToReorder(storeId: string, window: InsightWindow): Promise<FiguresOf<'due_to_reorder'>> {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ week: number | null; customers: number; dueNow: number }>(sql`
        with ${expectedReorders(window, storeId)}
        select case when due_day >= day and due_day < day + ${NEXT_WEEKS * 7}::int
            then (due_day - day) / 7 end as week,
          count(*)::int as customers,
          count(*) filter (
            where due_day between day - ${REORDER_MARGIN_DAYS}::int and day + ${REORDER_MARGIN_DAYS}::int
          )::int as "dueNow"
        from expected group by 1`),
    );
    const byWeek = new Map(rows.map((row) => [row.week, row.customers]));
    const first = new Date(`${window.periodEnd}T00:00:00Z`);
    const weeks = Array.from({ length: NEXT_WEEKS }, (_, index) => ({
      weekStart: new Date(first.getTime() + index * 7 * DAY_MS).toISOString().slice(0, 10),
      customers: byWeek.get(index) ?? 0,
    }));
    return { dueNow: rows.reduce((sum, row) => sum + row.dueNow, 0), weeks };
  }

  async reorderAudience(storeId: string, window: InsightWindow, limit: number) {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ id: string }>(sql`
        with ${expectedReorders(window, storeId)}
        select c.id from expected e
        join contacts c on c.store_id = ${storeId} and c.id = e.buyer_contact_id
        where c.deleted_at is null and c.kind <> 'not_customer'
          and e.due_day between e.day - ${REORDER_MARGIN_DAYS}::int and e.day + ${REORDER_MARGIN_DAYS}::int
        order by c.id limit ${limit}`),
    );
    return rows.map(({ id }) => id);
  }

  async districtAudience(storeId: string, window: InsightWindow, district: string, limit: number) {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ id: string }>(sql`
        with ${placedOrders(window, storeId)}
        select distinct c.id from placed p
        join contacts c on c.store_id = ${storeId} and c.id = p.buyer_contact_id
        where c.deleted_at is null and c.kind <> 'not_customer'
          and p.recipient_district = ${district}
          and p.created_at >= ${periodStartAt(window)}
        order by c.id limit ${limit}`),
    );
    return rows.map(({ id }) => id);
  }

  async bestTime(storeId: string, window: InsightWindow): Promise<FiguresOf<'best_time'>> {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ weekday: number; hour: number; orders: number }>(sql`
        with ${placedOrders(window, storeId)}
        select extract(dow from created_at at time zone ${window.timeZone})::int as weekday,
          extract(hour from created_at at time zone ${window.timeZone})::int as hour,
          count(*)::int as orders
        from placed where created_at >= ${periodStartAt(window)}
          and extract(hour from created_at at time zone ${window.timeZone})
            between ${EVENING_FROM_HOUR}::int and ${EVENING_TO_HOUR}::int
        group by 1, 2 order by orders desc, weekday, hour limit ${TOP_SLOTS}::int`),
    );
    return { topSlots: rows };
  }

  async nextCampaignTime(
    storeId: string,
    {
      weekday,
      hour,
      timeZone,
      earliest,
    }: {
      weekday: number;
      hour: number;
      timeZone: string;
      earliest: Date;
    },
  ): Promise<string | undefined> {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ scheduledFor: string }>(sql`
        with local_dates as (
          select (${earliest.toISOString()}::timestamptz at time zone ${timeZone})::date + day_offset
            as day
          from generate_series(0, 7) as offsets(day_offset)
        ), candidates as (
          select (day::timestamp + make_interval(hours => ${hour}::int))
            at time zone ${timeZone} as starts_at
          from local_dates
          where extract(dow from day) = ${weekday}::int
        )
        select to_char(starts_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "scheduledFor"
        from candidates where starts_at >= ${earliest.toISOString()}::timestamptz
        order by starts_at limit 1`),
    );
    return rows[0]?.scheduledFor;
  }

  async loyaltySteps(storeId: string, window: InsightWindow): Promise<FiguresOf<'loyalty_steps'>> {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<FiguresOf<'loyalty_steps'>>(sql`
        with ${placedOrders(window, storeId)}, buyers as (
          select buyer_contact_id, count(*) as lifetime_orders,
            bool_or(created_at >= ${periodStartAt(window)}) as active
          from placed where buyer_contact_id is not null group by buyer_contact_id
        )
        select count(*)::int as buyers,
          count(*) filter (where lifetime_orders >= 2)::int as "reachedSecond",
          count(*) filter (where lifetime_orders >= 3)::int as "reachedThird",
          count(*) filter (where lifetime_orders >= 5)::int as "reachedFifth"
        from buyers where active`),
    );
    return rows[0] ?? { buyers: 0, reachedSecond: 0, reachedThird: 0, reachedFifth: 0 };
  }

  async places(storeId: string, window: InsightWindow): Promise<FiguresOf<'places'>> {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ district: string; orders: number; customers: number; repeat: number }>(sql`
        with ${placedOrders(window, storeId)}, lifetime as (
          select buyer_contact_id, count(*) as lifetime_orders
          from placed where buyer_contact_id is not null group by buyer_contact_id
        )
        select p.recipient_district as district, count(*)::int as orders,
          count(distinct p.buyer_contact_id)::int as customers,
          count(distinct p.buyer_contact_id) filter (where l.lifetime_orders >= 2)::int as repeat
        from placed p left join lifetime l on l.buyer_contact_id = p.buyer_contact_id
        where p.created_at >= ${periodStartAt(window)} and p.recipient_district is not null
        group by p.recipient_district order by orders desc, district limit ${TOP_ROWS}::int`),
    );
    return {
      districts: rows.map(({ district, orders, customers, repeat }) => ({
        district,
        orders,
        customers,
        percentRepeat: customers === 0 ? 0 : Math.round((repeat / customers) * 1000) / 10,
      })),
    };
  }

  // A rebuild replaces numbers and sentences but keeps a "Not useful" hide, as long as the same
  // kind is rebuilt.
  async save(
    storeId: string,
    row: {
      kind: InsightFigures['kind'];
      source: InsightSource;
      periodStart: string;
      periodEnd: string;
      figures: InsightFigures;
      builtAt: Date;
    },
  ) {
    const [saved] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(customerInsights)
        .values({ storeId, ...row })
        .onConflictDoUpdate({
          target: [customerInsights.storeId, customerInsights.kind, customerInsights.source],
          set: {
            periodStart: row.periodStart,
            periodEnd: row.periodEnd,
            figures: row.figures,
            factText: null,
            tipText: null,
            aiRunId: null,
            builtAt: row.builtAt,
          },
        })
        .returning({ id: customerInsights.id }),
    );
    return saved?.id;
  }

  visible(storeId: string, source: InsightSource) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(customerInsights)
        .where(
          and(
            eq(customerInsights.storeId, storeId),
            eq(customerInsights.source, source),
            isNull(customerInsights.hiddenAt),
          ),
        ),
    );
  }

  async findVisible(storeId: string, insightId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(customerInsights)
        .where(
          and(
            eq(customerInsights.storeId, storeId),
            eq(customerInsights.id, insightId),
            isNull(customerInsights.hiddenAt),
          ),
        )
        .limit(1),
    );
    return row;
  }

  // The run id lets support trace a sentence back to the model call that wrote it.
  async saveSentences(
    storeId: string,
    insightId: string,
    sentences: { fact: string; tip: string },
    aiRunId: string,
  ) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(customerInsights)
        .set({ factText: sentences.fact, tipText: sentences.tip, aiRunId })
        .where(and(eq(customerInsights.storeId, storeId), eq(customerInsights.id, insightId))),
    );
  }

  async hide(storeId: string, insightId: string, userId: string, now: Date) {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .update(customerInsights)
        .set({ hiddenAt: now, hiddenByUserId: userId })
        .where(and(eq(customerInsights.storeId, storeId), eq(customerInsights.id, insightId)))
        .returning({ id: customerInsights.id }),
    );
    return rows.length > 0;
  }
}
