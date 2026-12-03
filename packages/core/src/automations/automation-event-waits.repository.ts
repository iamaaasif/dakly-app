import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { TenantDatabase } from '../platform/database/tenant-database';

type WaitingEvent = {
  runId: string;
  stepKey: string;
  wakeAt: string;
  providerMessageId: string | null;
};
type WaitSignal = { kind: 'replied' } | { kind: 'tapped'; sendStepId: string };

@Injectable()
export class AutomationEventWaitsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async hasScheduledWait(storeId: string, runId: string, stepKey: string): Promise<boolean> {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute(sql`
        select 1 from automation_run_steps
        where store_id = ${storeId} and run_id = ${runId} and step_key = ${stepKey}
          and kind = 'wait' and outcome = 'scheduled'`),
    );
    return rows.length > 0;
  }

  async recordLinkTap(
    storeId: string,
    { contactId, sendStepId, tappedAt }: { contactId: string; sendStepId: string; tappedAt: Date },
  ): Promise<void> {
    await this.database.forStore(storeId, (tx) =>
      tx.execute(sql`
        update automation_run_steps set link_tapped_at = ${tappedAt.toISOString()}::timestamptz
        where store_id = ${storeId} and id = ${sendStepId} and contact_id = ${contactId}
          and kind = 'send' and sent_at <= ${tappedAt.toISOString()}::timestamptz
          and (link_tapped_at is null or link_tapped_at > ${tappedAt.toISOString()}::timestamptz)`),
    );
  }

  async listWaiting(
    storeId: string,
    contactId: string,
    receivedAt: Date,
    signal: WaitSignal,
  ): Promise<WaitingEvent[]> {
    const sendMatch =
      signal.kind === 'tapped'
        ? sql`sent.id = ${signal.sendStepId}`
        : sql`sent.provider_message_id is not null`;
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute<WaitingEvent>(sql`
        select r.id as "runId", r.current_step_key as "stepKey", r.wake_at::text as "wakeAt",
          sent.provider_message_id as "providerMessageId"
        from automation_runs r
        join automations a on a.store_id = r.store_id and a.id = r.automation_id
        join automation_versions v on v.store_id = r.store_id and v.id = r.version_id
        join automation_run_steps waiting on waiting.store_id = r.store_id
          and waiting.run_id = r.id and waiting.step_key = r.current_step_key
        join automation_run_steps sent on sent.store_id = r.store_id and sent.run_id = r.id
          and sent.step_key = v.graph->'steps'->r.current_step_key->'wait'->>'stepKey'
        where r.store_id = ${storeId} and r.contact_id = ${contactId}
          and a.status = 'active' and not v.is_stopped
          and r.status = 'waiting' and r.wake_at > clock_timestamp()
          and waiting.kind = 'wait' and waiting.outcome = 'scheduled'
          and waiting.created_at < ${receivedAt.toISOString()}::timestamptz
          and v.graph->'steps'->r.current_step_key->'wait'->>'event' = ${signal.kind}
          and sent.kind = 'send' and sent.outcome = 'sent' and ${sendMatch}`),
    );
    return rows;
  }

  async wake(storeId: string, { runId, stepKey, wakeAt }: WaitingEvent): Promise<boolean> {
    const { rows } = await this.database.forStore(storeId, (tx) =>
      tx.execute(sql`
        update automation_runs r set wake_at = clock_timestamp(), updated_at = clock_timestamp()
        from automations a, automation_versions v
        where r.store_id = ${storeId} and r.id = ${runId} and r.current_step_key = ${stepKey}
          and r.status = 'waiting' and r.wake_at = ${wakeAt}::timestamptz
          and r.wake_at > clock_timestamp()
          and a.store_id = r.store_id and a.id = r.automation_id and a.status = 'active'
          and v.store_id = r.store_id and v.id = r.version_id and not v.is_stopped
        returning r.id`),
    );
    return rows.length > 0;
  }
}
