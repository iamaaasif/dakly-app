import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, inArray, isNotNull, lte, ne, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';

import {
  automationRuns,
  automationRunSteps,
  automations,
  automationVersions,
} from '@dakly/db/schema/automations';

import { TenantDatabase } from '../platform/database/tenant-database';

const currentRun = alias(automationRuns, 'current_run');

// Compare in Postgres to preserve the timestamp's sub-millisecond precision.
const earlierEntry = sql<boolean>`(${automationRuns.enteredAt}, ${automationRuns.id})
  < (${currentRun.enteredAt}, ${currentRun.id})`;

const otherWorkflow = and(
  eq(automationRuns.storeId, currentRun.storeId),
  eq(automationRuns.contactId, currentRun.contactId),
  ne(automationRuns.automationId, currentRun.automationId),
);
const workflow = and(
  eq(automations.storeId, automationRuns.storeId),
  eq(automations.id, automationRuns.automationId),
);

@Injectable()
export class AutomationPriorityRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  dueMarketingSteps(storeId: string, contactId: string, runId: string, dueBy: Date) {
    const graphStep = sql`${automationVersions.graph}->'steps'->${automationRuns.currentStepKey}`;
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          runId: automationRuns.id,
          automationId: automationRuns.automationId,
          templateKey: automations.templateKey,
          earlierEntry,
          graph: automationVersions.graph,
          stepKey: automationRuns.currentStepKey,
          reviewApprovedStepKey: automationRuns.reviewApprovedStepKey,
          triggerKey: automationRuns.triggerKey,
          orderId: automationRuns.triggerOrderId,
          enteredAt: automationRuns.enteredAt,
          wakeAt: automationRuns.wakeAt,
          attempts: automationRuns.attempts,
          automationStatus: automations.status,
          isVersionStopped: automationVersions.isStopped,
          balanceResumedAt: automations.balanceResumedAt,
          hasBalanceResumeSendAllowance: automations.hasBalanceResumeSendAllowance,
        })
        .from(currentRun)
        .innerJoin(automationRuns, otherWorkflow)
        .innerJoin(automations, workflow)
        .innerJoin(
          automationVersions,
          and(
            eq(automationVersions.storeId, storeId),
            eq(automationVersions.id, automationRuns.versionId),
          ),
        )
        .where(
          and(
            eq(currentRun.storeId, storeId),
            eq(currentRun.contactId, contactId),
            eq(currentRun.id, runId),
            eq(automations.status, 'active'),
            eq(automationVersions.isStopped, false),
            inArray(automationRuns.status, ['waiting', 'running']),
            lte(automationRuns.wakeAt, dueBy),
            sql`(${graphStep})->>'kind' = 'send' and (${graphStep})->>'category' = 'marketing'`,
            notExists(
              tx
                .select({ id: automationRunSteps.id })
                .from(automationRunSteps)
                .where(
                  and(
                    eq(automationRunSteps.storeId, storeId),
                    eq(automationRunSteps.runId, automationRuns.id),
                    eq(automationRunSteps.stepKey, automationRuns.currentStepKey),
                  ),
                ),
            ),
          ),
        ),
    );
  }

  committedMarketingSteps(storeId: string, contactId: string, runId: string, sentAfter: Date) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({ templateKey: automations.templateKey, earlierEntry })
        .from(currentRun)
        .innerJoin(automationRuns, otherWorkflow)
        .innerJoin(automations, workflow)
        .innerJoin(
          automationRunSteps,
          and(
            eq(automationRunSteps.storeId, storeId),
            eq(automationRunSteps.contactId, contactId),
            eq(automationRunSteps.runId, automationRuns.id),
          ),
        )
        .where(
          and(
            eq(currentRun.storeId, storeId),
            eq(currentRun.contactId, contactId),
            eq(currentRun.id, runId),
            eq(automationRunSteps.kind, 'send'),
            eq(automationRunSteps.category, 'marketing'),
            isNotNull(automationRunSteps.channel),
            gt(automationRunSteps.sentAt, sentAfter),
            sql`coalesce(${automationRunSteps.firstTriedAt}, ${automationRunSteps.sentAt})
              >= greatest(${currentRun.wakeAt}, date_trunc('milliseconds', ${currentRun.enteredAt}))`,
            inArray(automationRunSteps.outcome, [
              'sending',
              'sent',
              'delivered',
              'read',
              'unconfirmed',
            ]),
          ),
        ),
    );
  }
}
