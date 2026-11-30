import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { TenantDatabase } from '../platform/database/tenant-database';
import type { AiChatReportRange } from './ai-chat-report.repository';

export type AiVersionTotals = {
  promptVersion: string;
  model: string;
  chats: number;
  replies: number;
  toolRounds: number;
  latencyMs: number;
  costPoisha: bigint;
  handedOver: number;
  ordersWon: number;
  thumbsDownReplies: number;
};

// One row per chat the AI replied in during the period, put under the prompt version and model of
// its last reply, then summed. Runs with no conversation (practice chats) are left out.
@Injectable()
export class AiVersionReportRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async read(storeId: string, range: AiChatReportRange) {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<{
        prompt_version: string;
        model: string;
        chats: number;
        replies: number;
        tool_rounds: number;
        latency_ms: number;
        cost_poisha: string;
        handed_over: number;
        orders_won: number;
        thumbs_down: number;
      }>(sql`
        ${chatTotals(storeId, range)}
        select l.prompt_version, l.model,
          count(*)::int as chats,
          sum(t.replies)::int as replies,
          sum(t.tool_rounds)::int as tool_rounds,
          sum(t.latency_ms)::bigint as latency_ms,
          sum(t.cost_poisha)::text as cost_poisha,
          count(*) filter (where c.handed_over_at >= b.starts and c.handed_over_at < b.ends)::int
            as handed_over,
          count(*) filter (where exists (
            select 1 from orders o
            where o.store_id = ${storeId} and o.conversation_id = l.conversation_id
              and o.created_by_type = 'ai' and o.confirmed_at is not null and o.stage <> 'cancelled'
          ))::int as orders_won,
          coalesce(sum((
            select count(*) from messages m
            where m.store_id = ${storeId} and m.conversation_id = l.conversation_id
              and m.author_type = 'ai' and m.ai_rating = 'bad'
              and m.created_at >= b.starts and m.created_at < b.ends
          )), 0)::int as thumbs_down
        from last_run l
        join totals t on t.conversation_id = l.conversation_id
        join conversations c on c.store_id = ${storeId} and c.id = l.conversation_id
        cross join bounds b
        group by l.prompt_version, l.model
        order by chats desc, l.prompt_version desc`),
    );
    return rows.map((row): AiVersionTotals => ({
      promptVersion: row.prompt_version,
      model: row.model,
      chats: row.chats,
      replies: row.replies,
      toolRounds: row.tool_rounds,
      latencyMs: Number(row.latency_ms),
      costPoisha: BigInt(row.cost_poisha),
      handedOver: row.handed_over,
      ordersWon: row.orders_won,
      thumbsDownReplies: row.thumbs_down,
    }));
  }
}

// bounds, last_run and totals: the chats in the range, each with its last version and its sums.
function chatTotals(storeId: string, { from, through, timeZone }: AiChatReportRange) {
  return sql`
        with bounds as (
          select (${from}::date)::timestamp at time zone ${timeZone} as starts,
            (${through}::date + 1)::timestamp at time zone ${timeZone} as ends
        ),
        runs as (
          select r.subject_id as conversation_id, r.prompt_version, r.model, r.created_at,
            r.latency_ms, r.cost_poisha, r.tool_calls, r.outcome
          from ai_runs r, bounds b
          where r.store_id = ${storeId} and r.purpose = 'chat_reply'
            and r.subject_type = 'conversation' and r.subject_id is not null
            and r.created_at >= b.starts and r.created_at < b.ends
        ),
        last_run as (
          select distinct on (conversation_id) conversation_id, prompt_version, model
          from runs
          order by conversation_id, created_at desc
        ),
        totals as (
          select conversation_id,
            count(*) filter (where tool_calls is null and outcome in ('completed', 'sent')) as replies,
            count(*) filter (where tool_calls is not null) as tool_rounds,
            coalesce(sum(latency_ms), 0) as latency_ms,
            coalesce(sum(cost_poisha), 0) as cost_poisha
          from runs
          group by conversation_id
        )
  `;
}
