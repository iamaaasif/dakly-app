import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import type { Database } from '@dakly/db/client';
import { outboxEvents } from '@dakly/db/schema/platform';

import { DATABASE } from '../database/database.tokens';
import { TenantDatabase } from '../database/tenant-database';

type NewOutboxEvent = { type: string; payload: unknown; occurredAt: Date };

type ClaimedOutboxEvent = {
  id: string;
  storeId: string;
  type: string;
  payload: unknown;
  occurredAt: string;
  attempts: number;
};

// The outbox is global: direct app access is insert-only. Other operations use
// SECURITY DEFINER functions.
@Injectable()
export class OutboxRepository {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(TenantDatabase) private readonly tenant: TenantDatabase,
  ) {}

  async insert(storeId: string, events: NewOutboxEvent[]) {
    await this.tenant.inTransaction(storeId, (tx) =>
      // A birthday sweep can revisit a page after it has published that local day.
      tx
        .insert(outboxEvents)
        .values(events.map((event) => ({ storeId, ...event })))
        .onConflictDoNothing(),
    );
  }

  async retireContactTags(storeId: string, contactIds: string[]): Promise<void> {
    await this.tenant.inTransaction(storeId, (tx) =>
      tx.execute(
        sql`select public.redact_published_contact_tags(${sql.param(contactIds)}::uuid[])`,
      ),
    );
  }

  async readContactTag(storeId: string, id: string) {
    return this.tenant.forStore(storeId, async (tx) => {
      const { rows } = await tx.execute<Pick<ClaimedOutboxEvent, 'payload' | 'occurredAt'>>(sql`
        select
          payload,
          to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "occurredAt"
        from public.read_outbox_contact_tag(${id}::uuid)`);
      return rows[0];
    });
  }

  async retireContactPostbacks(storeId: string, contactId: string, conversationIds: string[]) {
    await this.tenant.inTransaction(storeId, (tx) =>
      tx.execute(sql`select public.retire_erased_postbacks(
        ${contactId}::uuid, ${sql.param(conversationIds)}::uuid[]
      )`),
    );
  }

  async readPostback(storeId: string, id: string) {
    return this.tenant.forStore(storeId, async (tx) => {
      const { rows } = await tx.execute<Pick<ClaimedOutboxEvent, 'payload' | 'occurredAt'>>(sql`
        select payload,
          to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "occurredAt"
        from public.read_outbox_postback(${id}::uuid)`);
      return rows[0];
    });
  }

  async preparePostbackCleanup() {
    await this.database.execute(sql`select public.prepare_outbox_postback_queue_cleanup()`);
  }

  async postbacksToClean(limit: number) {
    const { rows } = await this.database.execute<{ id: string; storeId: string }>(sql`
      select id, store_id as "storeId" from public.outbox_postback_queue_cleanup(${limit})`);
    return rows;
  }

  async finishPostbackCleanup(storeId: string, id: string) {
    await this.database.execute(sql`select public.finish_outbox_postback_queue_cleanup(
      ${id}::uuid, ${storeId}::uuid
    )`);
  }

  // One autocommit statement, so the claim's row locks end before the relay talks to Valkey.
  async claim(limit: number) {
    return (
      await this.database.execute<ClaimedOutboxEvent>(sql`
        select
          id,
          store_id as "storeId",
          type,
          payload,
          to_char(occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "occurredAt",
          attempts
        from claim_outbox_events(${limit})
        order by id`)
    ).rows;
  }

  async markPublished(ids: string[]) {
    await this.database.execute(
      sql`select mark_outbox_events_published(${sql.param(ids)}::uuid[])`,
    );
  }

  // Counts expired events deleted or reduced to a pending queue-cleanup marker.
  async purgePublishedBatch(limit: number): Promise<number> {
    const { rows } = await this.database.execute<{ processed: number }>(
      sql`select public.purge_published_outbox_batch(${limit}) as processed`,
    );
    return rows[0]?.processed ?? 0;
  }
}
