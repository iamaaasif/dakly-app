import { and, eq, sql } from 'drizzle-orm';

import { automationRunSteps } from '@dakly/db/schema/automations';

import type { Transaction } from '../platform/database/scoped-transactions';

export type ReplyButtonQuery = {
  runId: string;
  contactId: string;
  stepKey: string;
  buttonKeys: string[];
};

export async function hasMessengerReplyButton(
  storeId: string,
  tx: Transaction,
  { runId, contactId, stepKey, buttonKeys }: ReplyButtonQuery,
): Promise<boolean> {
  const [matched] = await tx
    .select({ id: automationRunSteps.id })
    .from(automationRunSteps)
    .where(
      and(
        eq(automationRunSteps.storeId, storeId),
        eq(automationRunSteps.runId, runId),
        eq(automationRunSteps.contactId, contactId),
        eq(automationRunSteps.stepKey, stepKey),
        eq(automationRunSteps.kind, 'send'),
        eq(automationRunSteps.channel, 'messenger'),
        sql`jsonb_exists_any(${automationRunSteps.replyButtonKeys}, ${sql.param(buttonKeys)}::text[])`,
      ),
    )
    .limit(1);
  return Boolean(matched);
}
