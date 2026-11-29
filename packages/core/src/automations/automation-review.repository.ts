import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, inArray, isNotNull, sql } from 'drizzle-orm';

import { automationRuns, automationVersions } from '@dakly/db/schema/automations';
import { contacts } from '@dakly/db/schema/contacts';

import { TenantDatabase } from '../platform/database/tenant-database';

const LIST_LIMIT = 200;

@Injectable()
export class AutomationReviewRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // Held runs wait with no wake time, so the sweeper never claims them.
  private held(storeId: string, automationId: string, runIds?: string[]) {
    return and(
      eq(automationRuns.storeId, storeId),
      eq(automationRuns.automationId, automationId),
      eq(automationRuns.status, 'waiting'),
      isNotNull(automationRuns.heldForReviewAt),
      runIds ? inArray(automationRuns.id, runIds) : undefined,
    );
  }

  list(storeId: string, automationId: string) {
    return this.database.forStore(storeId, async (tx) => {
      const [total] = await tx
        .select({ count: count() })
        .from(automationRuns)
        .where(this.held(storeId, automationId));
      const items = await tx
        .select({
          runId: automationRuns.id,
          contactId: automationRuns.contactId,
          contactName: contacts.name,
          stepKey: automationRuns.currentStepKey,
          heldAt: automationRuns.heldForReviewAt,
          graph: automationVersions.graph,
        })
        .from(automationRuns)
        .innerJoin(
          automationVersions,
          and(
            eq(automationVersions.storeId, automationRuns.storeId),
            eq(automationVersions.id, automationRuns.versionId),
          ),
        )
        .innerJoin(
          contacts,
          and(
            eq(contacts.storeId, automationRuns.storeId),
            eq(contacts.id, automationRuns.contactId),
          ),
        )
        .where(this.held(storeId, automationId))
        .orderBy(asc(automationRuns.heldForReviewAt), asc(automationRuns.id))
        .limit(LIST_LIMIT);
      return { total: total?.count ?? 0, items };
    });
  }

  // The run keeps its step and the runner sends it on the next sweep, through the usual gate.
  async approve(storeId: string, automationId: string, runIds?: string[]): Promise<number> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .update(automationRuns)
        .set({
          heldForReviewAt: null,
          reviewApprovedStepKey: sql`${automationRuns.currentStepKey}`,
          wakeAt: sql`now()`,
        })
        .where(this.held(storeId, automationId, runIds))
        .returning({ id: automationRuns.id }),
    );
    return rows.length;
  }

  async cancel(storeId: string, automationId: string, runIds?: string[]): Promise<number> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .update(automationRuns)
        .set({
          status: 'exited',
          exitReason: 'review_cancelled',
          heldForReviewAt: null,
          finishedAt: sql`now()`,
        })
        .where(this.held(storeId, automationId, runIds))
        .returning({ id: automationRuns.id }),
    );
    return rows.length;
  }
}
