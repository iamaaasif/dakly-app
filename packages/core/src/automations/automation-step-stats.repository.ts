import { Inject, Injectable } from '@nestjs/common';
import { and, count, countDistinct, eq, sql } from 'drizzle-orm';

import { automationRuns, automationRunSteps } from '@dakly/db/schema/automations';

import { TenantDatabase } from '../platform/database/tenant-database';

type Tx = Parameters<Parameters<TenantDatabase['forStore']>[1]>[0];

type MoneyRow = { stepKey: string; orders: number; revenuePoisha: string };

type SplitResultRow = {
  stepKey: string;
  path: number;
  people: number;
  sent: number;
  delivered: number;
  read: number;
  tapped: number;
  orders: number;
  revenuePoisha: string;
};

@Injectable()
export class AutomationStepStatsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  stepStats(storeId: string, automationId: string) {
    return this.database.forStore(storeId, async (tx) => ({
      steps: await this.counts(tx, storeId, automationId),
      money: await this.money(tx, storeId, automationId),
      splits: await this.splits(tx, storeId, automationId),
    }));
  }

  private counts(tx: Tx, storeId: string, automationId: string) {
    return tx
      .select({
        stepKey: automationRunSteps.stepKey,
        reached: countDistinct(automationRunSteps.runId),
        sent: count(automationRunSteps.sentAt),
        skipped: sql<number>`count(*) filter (
          where ${automationRunSteps.kind} = 'send'
            and ${automationRunSteps.outcome} in ('skipped', 'lower_priority')
        )::int`,
        delivered: count(automationRunSteps.deliveredAt),
        read: count(automationRunSteps.readAt),
        tapped: count(automationRunSteps.tappedAt),
      })
      .from(automationRunSteps)
      .innerJoin(
        automationRuns,
        and(
          eq(automationRuns.storeId, automationRunSteps.storeId),
          eq(automationRuns.id, automationRunSteps.runId),
        ),
      )
      .where(
        and(eq(automationRunSteps.storeId, storeId), eq(automationRuns.automationId, automationId)),
      )
      .groupBy(automationRunSteps.stepKey);
  }

  // Counted apart from the sends, so a message with several orders does not repeat its sends.
  private async money(tx: Tx, storeId: string, automationId: string) {
    const { rows } = await tx.execute<MoneyRow>(sql`
      select s.step_key as "stepKey", count(*)::int as orders,
        coalesce(sum(o.attributed_amount_poisha), 0)::text as "revenuePoisha"
      from orders o
      join automation_run_steps s on s.store_id = o.store_id and s.id = o.attributed_touch_id
      join automation_runs r on r.store_id = s.store_id and r.id = s.run_id
      where o.store_id = ${storeId} and r.automation_id = ${automationId}
        and o.attributed_source_type = 'automation'
      group by s.step_key`);
    return rows;
  }

  // Per random path: the people sent down it and what the messages after the split did.
  private async splits(tx: Tx, storeId: string, automationId: string) {
    const { rows } = await tx.execute<SplitResultRow>(sql`
      select p.step_key as "stepKey", substring(p.outcome from 6)::int as path,
        count(distinct p.run_id)::int as people,
        count(t.sent_at)::int as sent, count(t.delivered_at)::int as delivered,
        count(t.read_at)::int as read, count(t.tapped_at)::int as tapped,
        coalesce(sum(m.orders), 0)::int as orders,
        coalesce(sum(m.revenue), 0)::text as "revenuePoisha"
      from automation_run_steps p
      join automation_runs r on r.store_id = p.store_id and r.id = p.run_id
      left join automation_run_steps t on t.store_id = p.store_id and t.run_id = p.run_id
        and t.kind = 'send' and t.created_at >= p.created_at
      left join lateral (
        select count(*) as orders, sum(o.attributed_amount_poisha) as revenue
        from orders o
        where o.store_id = t.store_id and o.attributed_touch_id = t.id
          and o.attributed_source_type = 'automation'
      ) m on true
      where p.store_id = ${storeId} and r.automation_id = ${automationId}
        and p.kind = 'random_split' and p.outcome ~ '^path_[0-9]+$'
      group by p.step_key, p.outcome`);
    return rows;
  }
}
