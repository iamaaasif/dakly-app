import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lte, or, sql } from 'drizzle-orm';

import type { LaterLeadEvidence } from '@dakly/contracts/chats';
import type { Database } from '@dakly/db/client';
import { conversations } from '@dakly/db/schema/chats';

import { DATABASE } from '../platform/database/database.tokens';
import { TenantDatabase } from '../platform/database/tenant-database';

export type LaterLeadSchedule = {
  lead: LaterLeadEvidence;
  dueAt: Date;
  temperature: 'hot' | 'warm';
};

@Injectable()
export class LaterLeadsRepository {
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(DATABASE) private readonly globalDatabase: Database,
  ) {}

  record(storeId: string, id: string, { lead, dueAt, temperature }: LaterLeadSchedule) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .update(conversations)
        .set({
          laterLead: lead,
          laterLeadDueAt: dueAt,
          laterLeadFinishedAt: null,
          leadTemperature: temperature,
        })
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.id, id),
            eq(conversations.lastInboundAt, new Date(lead.receivedAt)),
            sql`(select m.id from messages m where m.store_id = ${storeId}
              and m.conversation_id = ${id} and m.direction = 'in' and m.kind <> 'note'
              order by m.created_at desc, m.id desc limit 1) = ${lead.messageId}::uuid`,
            or(
              isNull(conversations.laterLead),
              sql`${conversations.laterLead}->>'messageId' <> ${lead.messageId}`,
            ),
          ),
        ),
    );
  }

  async due(storeId: string, id: string, now: Date) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          lead: conversations.laterLead,
          temperature: conversations.leadTemperature,
          contactId: conversations.contactId,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.id, id),
            lte(conversations.laterLeadDueAt, now),
            isNull(conversations.laterLeadFinishedAt),
          ),
        ),
    );
    return row?.lead ? { ...row, lead: row.lead } : undefined;
  }

  finish(storeId: string, id: string, messageId: string, now: Date) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .update(conversations)
        .set({ laterLeadFinishedAt: now })
        .where(
          and(
            eq(conversations.storeId, storeId),
            eq(conversations.id, id),
            sql`${conversations.laterLead}->>'messageId' = ${messageId}`,
          ),
        ),
    );
  }

  async stillCurrent(
    storeId: string,
    conversationId: string,
    source: [messageId: string, quotedPricePoisha: string],
  ) {
    const [messageId, price] = source;
    const result = await this.database.forStore(storeId, (tx) =>
      tx.execute<{ current: boolean }>(sql`
        select exists (
          select 1 from conversations c
          join products p on p.store_id = c.store_id and p.id = (c.later_lead->>'productId')::uuid
          join ai_agent_settings settings on settings.store_id = c.store_id
          join channel_connections channel on channel.store_id = c.store_id and channel.id = c.channel_connection_id
          join lateral (
            select count(*) > 0 and bool_and(
              (not p.is_stock_tracked or v.on_hand > v.reserved)
              and coalesce(v.sale_price_poisha, v.price_override_poisha, p.price_poisha) > 0
              and (${price} = '' or coalesce(v.sale_price_poisha, v.price_override_poisha, p.price_poisha)::text = ${price})
            ) as available
            from product_variants v where v.store_id = p.store_id and v.product_id = p.id
              and v.status <> 'archived'
          ) variants on variants.available
          where c.store_id = ${storeId} and c.id = ${conversationId} and c.responder = 'ai'
            and c.later_lead->>'messageId' = ${messageId}
            and c.last_inbound_at = (c.later_lead->>'receivedAt')::timestamptz
            and (select m.id from messages m where m.store_id = c.store_id and m.conversation_id = c.id
              and m.direction = 'in' and m.kind <> 'note'
              order by m.created_at desc, m.id desc limit 1) = ${messageId}::uuid
            and settings.is_auto_reply_on
            and (channel.is_ai_live or settings.testers ? c.contact_id::text)
            and coalesce(settings.abilities->>'followUp', 'hot') in (
              case when c.lead_temperature = 'hot' then 'hot' end, 'hot_and_warm'
            )
            and p.status = 'active' and (p.is_stock_tracked or p.stock_status = 'in_stock')
            and not exists (
              select 1 from conversations newer
              where newer.store_id = c.store_id and newer.contact_id = c.contact_id
                and newer.last_inbound_at > c.last_inbound_at
            )
            and not exists (
              select 1 from orders o where o.store_id = c.store_id and o.buyer_contact_id = c.contact_id
                and o.created_at >= c.last_inbound_at
            )
        ) as current
      `),
    );
    return result.rows[0]?.current ?? false;
  }

  async dueIds(now: Date) {
    const result = await this.globalDatabase.execute<{ storeId: string; conversationId: string }>(
      sql`select store_id as "storeId", conversation_id as "conversationId" from due_later_lead_follow_ups(${now})`,
    );
    return result.rows;
  }
}
