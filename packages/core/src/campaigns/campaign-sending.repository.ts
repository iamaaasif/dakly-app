import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, exists, gt, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';

import type { Database } from '@dakly/db/client';
import { campaignRecipients, campaigns, whatsappTemplates } from '@dakly/db/schema/campaigns';

import { DATABASE } from '../platform/database/database.tokens';
import { TenantDatabase } from '../platform/database/tenant-database';
import { type Campaign, recipientsWhere } from './campaigns.repository';

export type ClaimableRecipient = {
  id: string;
  contactId: string;
  contactIdentityId: string | null;
  destinationAddress: string | null;
  providerMessageId: string | null;
  dispatchStartedAt: Date | null;
  optOutLinkCode: string | null;
  redirectLinkCodes: string[] | null;
  sendAttempts: number;
} & ({ status: 'queued'; claimedAt: Date | null } | { status: 'sending'; claimedAt: Date });
type RecipientRow = typeof campaignRecipients.$inferSelect;
type RecipientStatus = RecipientRow['status'];
type RecipientChange = Pick<RecipientRow, 'status'> &
  Partial<
    Omit<
      RecipientRow,
      | 'id'
      | 'storeId'
      | 'campaignId'
      | 'contactId'
      | 'contactIdentityId'
      | 'destinationAddress'
      | 'createdAt'
    >
  >;

const CAMPAIGNS_PER_STORE = 100;

// The sender's reads and writes: the sweeps, the recipient claims and the settlement.
@Injectable()
export class CampaignSendingRepository {
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(DATABASE) private readonly global: Database,
  ) {}

  // Only the due store IDs cross RLS. The update below runs in the tenant transaction.
  async listDueStores(asOf: Date, after: string | null, limit: number): Promise<string[]> {
    const result = await this.global.execute<{ storeId: string }>(sql`
      select store_id as "storeId" from campaign_send_work_stores(${asOf.toISOString()}::timestamptz,
        ${after}::uuid, ${limit}::integer)
    `);
    return result.rows.map(({ storeId }) => storeId);
  }

  async startDueInStore(storeId: string, now: Date): Promise<void> {
    const eligible = and(
      eq(campaigns.storeId, storeId),
      sql`${campaigns.status} = 'scheduled'`,
      lte(campaigns.scheduledFor, now),
    );
    await this.database.forStore(storeId, async (tx) => {
      // Select the bounded batch once. A lock held by an edit or cancellation skips that row.
      const due = tx
        .$with('due_campaigns_to_start')
        .as(
          tx
            .select({ id: campaigns.id })
            .from(campaigns)
            .where(eligible)
            .orderBy(asc(campaigns.scheduledFor), asc(campaigns.id))
            .limit(CAMPAIGNS_PER_STORE)
            .for('update', { skipLocked: true }),
        );
      await tx
        .with(due)
        .update(campaigns)
        .set({ status: 'sending', startedAt: now, updatedAt: now })
        .where(and(eligible, inArray(campaigns.id, tx.select({ id: due.id }).from(due))));
    });
  }

  // A campaign paused for its template sends again once Meta approves that template at a rating
  // that is not red; nothing else ends this pause.
  async resumeTemplatePaused(storeId: string, now: Date): Promise<void> {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(campaigns)
        .set({ status: 'sending', pauseReason: null, updatedAt: now })
        .where(
          and(
            eq(campaigns.storeId, storeId),
            eq(campaigns.status, 'paused'),
            inArray(campaigns.pauseReason, ['template_rejected', 'whatsapp_quality']),
            exists(
              tx
                .select({ one: sql`1` })
                .from(whatsappTemplates)
                .where(
                  and(
                    eq(whatsappTemplates.storeId, campaigns.storeId),
                    eq(whatsappTemplates.id, campaigns.whatsappTemplateId),
                    eq(whatsappTemplates.status, 'approved'),
                    eq(whatsappTemplates.category, 'marketing'),
                    ne(whatsappTemplates.qualityRating, 'red'),
                  ),
                ),
            ),
          ),
        ),
    );
  }

  // Prefer approved work, then settle ready cancellations before sending.
  async nextCampaignId(storeId: string, expiredBefore: Date): Promise<string | undefined> {
    const active = sql`${campaigns.status} = 'sending'`;
    const cancelled = sql`${campaigns.status} = 'cancelled' and ${campaigns.settlementPendingAt} is not null`;
    const recipients = sql`select 1 from campaign_recipients r
      where r.store_id = ${storeId} and r.campaign_id = ${campaigns.id}`;
    const ready = sql`(
      exists (${recipients} and (r.status = 'queued' or
        (r.status = 'sending' and r.claimed_at < ${expiredBefore.toISOString()}::timestamptz)))
      or not exists (${recipients} and r.status in ('queued', 'sending'))
    )`;
    const [next] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: campaigns.id })
        .from(campaigns)
        .where(and(eq(campaigns.storeId, storeId), or(active, cancelled), ready))
        .orderBy(
          asc(sql`${campaigns.approvedAt} is null`),
          asc(sql`${campaigns.status} <> 'cancelled'`),
          asc(sql`coalesce(${campaigns.startedAt}, ${campaigns.approvedAt})`),
          asc(campaigns.id),
        )
        .limit(1),
    );
    return next?.id;
  }

  lockCampaignsForRecovery(storeId: string) {
    return this.database.inTransaction(storeId, (tx) =>
      tx
        .select({ id: campaigns.id, status: campaigns.status })
        .from(campaigns)
        .where(
          and(
            eq(campaigns.storeId, storeId),
            or(
              inArray(campaigns.status, ['approving', 'scheduled', 'sending', 'paused']),
              and(
                eq(campaigns.status, 'cancelled'),
                sql`${campaigns.settlementPendingAt} is not null`,
              ),
            ),
          ),
        )
        .orderBy(asc(campaigns.id))
        .for('update'),
    );
  }

  // Undo claims that have yet to authorize this attempt. Keep earlier ambiguous submissions
  // eligible for reconciliation and leave current authorizations and provider receipts intact.
  retireUnsubmittedForRecovery(storeId: string, campaignId: string) {
    const { status, claimedAt, dispatchStartedAt, providerMessageId } = campaignRecipients;
    return this.database.inTransaction(storeId, (tx) =>
      tx
        .update(campaignRecipients)
        .set({
          status: sql`case when ${dispatchStartedAt} is null then 'cancelled' else 'sending' end`,
          claimedAt: dispatchStartedAt,
        })
        .where(
          and(
            recipientsWhere(storeId, campaignId),
            eq(status, 'sending'),
            isNull(providerMessageId),
            or(isNull(dispatchStartedAt), lt(dispatchStartedAt, claimedAt)),
          ),
        ),
    );
  }

  async lockNextRecipient(
    storeId: string,
    campaign: Pick<Campaign, 'id' | 'status'>,
    claimedBefore: Date,
  ): Promise<ClaimableRecipient | undefined> {
    const expired = and(
      eq(campaignRecipients.status, 'sending'),
      lt(campaignRecipients.claimedAt, claimedBefore),
    );
    const eligible =
      campaign.status === 'sending'
        ? or(expired, eq(campaignRecipients.status, 'queued'))
        : expired;
    const [row] = await this.database.inTransaction(storeId, (tx) =>
      tx
        .select({
          id: campaignRecipients.id,
          contactId: campaignRecipients.contactId,
          contactIdentityId: campaignRecipients.contactIdentityId,
          destinationAddress: campaignRecipients.destinationAddress,
          providerMessageId: campaignRecipients.providerMessageId,
          claimedAt: campaignRecipients.claimedAt,
          dispatchStartedAt: campaignRecipients.dispatchStartedAt,
          optOutLinkCode: campaignRecipients.optOutLinkCode,
          redirectLinkCodes: campaignRecipients.redirectLinkCodes,
          status: sql<ClaimableRecipient['status']>`${campaignRecipients.status}`,
          sendAttempts: campaignRecipients.sendAttempts,
        })
        .from(campaignRecipients)
        .where(and(recipientsWhere(storeId, campaign.id), eligible))
        .orderBy(asc(campaignRecipients.id))
        .limit(1)
        .for('update', { skipLocked: true }),
    );
    // The expiry predicate excludes null claim times from sending rows.
    return row as ClaimableRecipient | undefined;
  }

  async authorizeSubmission(storeId: string, id: string, claimedAt: Date, expiresAt: Date) {
    const claim = and(
      eq(campaignRecipients.storeId, storeId),
      eq(campaignRecipients.id, id),
      eq(campaignRecipients.status, 'sending'),
      eq(campaignRecipients.claimedAt, claimedAt),
      isNull(campaignRecipients.providerMessageId),
    );
    return this.database.forStore(storeId, async (tx) => {
      const [locked] = await tx
        .select({ id: campaignRecipients.id })
        .from(campaignRecipients)
        .where(claim)
        .for('update');
      if (!locked) return false;
      // Sample the database clock after the lock wait, before authorizing the submission.
      const [row] = await tx
        .update(campaignRecipients)
        .set({
          dispatchStartedAt: claimedAt,
          sendAttempts: sql`${campaignRecipients.sendAttempts} + 1`,
        })
        .where(and(claim, sql`clock_timestamp() < ${expiresAt.toISOString()}::timestamptz`))
        .returning({ id: campaignRecipients.id });
      return row !== undefined;
    });
  }

  restoreUnsubmitted(
    storeId: string,
    prior: ClaimableRecipient,
    claimedAt: Date,
    cancelled: boolean,
  ) {
    const { id, status, claimedAt: previousClaim, dispatchStartedAt, sendAttempts } = prior;
    return this.changeRecipient(
      storeId,
      id,
      { status: 'sending', claimedAt, uncertainReceipt: null },
      {
        status: cancelled && status === 'queued' ? 'cancelled' : status,
        claimedAt: previousClaim,
        dispatchStartedAt,
        sendAttempts,
        smsCredits: null,
        errorCode: null,
        failedAt: null,
      },
    );
  }

  // Meta took the message and then reported it undeliverable. Returns the campaign of the
  // recipient that changed, or nothing when the message is not a campaign's or was settled.
  async failAccepted(
    storeId: string,
    providerMessageId: string,
    errorCode: string,
    failedAt: Date,
  ): Promise<string | undefined> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(campaignRecipients)
        .set({ status: 'failed', errorCode, failedAt, claimedAt: null })
        .where(
          and(
            eq(campaignRecipients.storeId, storeId),
            eq(campaignRecipients.providerMessageId, providerMessageId),
            inArray(campaignRecipients.status, ['sending', 'sent', 'delivered', 'read']),
          ),
        )
        .returning({ campaignId: campaignRecipients.campaignId }),
    );
    return row?.campaignId;
  }

  // Meta's marketing limit for one person lasts a day, so another try before then fails again.
  async hasRecentMarketingLimit(storeId: string, contactId: string, since: Date) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: campaignRecipients.id })
        .from(campaignRecipients)
        .where(
          and(
            eq(campaignRecipients.storeId, storeId),
            eq(campaignRecipients.contactId, contactId),
            eq(campaignRecipients.errorCode, 'meta_user_limit'),
            gt(campaignRecipients.failedAt, since),
          ),
        )
        .limit(1),
    );
    return row !== undefined;
  }

  // Guarded on the status, and on the claim when one is given, so a stale worker cannot overwrite
  // a newer claim.
  async changeRecipient(
    storeId: string,
    id: string,
    from: {
      status: RecipientStatus;
      claimedAt?: Date;
      uncertainReceipt?: string | null;
      providerMessageId?: string;
    },
    change: RecipientChange,
  ): Promise<boolean> {
    const { status, claimedAt, uncertainReceipt } = from;
    const { status: currentStatus, errorCode, providerMessageId } = campaignRecipients;
    const sameStatus = eq(currentStatus, status);
    const unknown = and(eq(currentStatus, 'failed'), eq(errorCode, 'outcome_unknown'));
    // A late provider acceptance can replace an unknown outcome for the same receipt.
    const guardedStatus =
      uncertainReceipt !== undefined
        ? and(
            or(sameStatus, unknown),
            or(
              isNull(providerMessageId),
              uncertainReceipt ? eq(providerMessageId, uncertainReceipt) : undefined,
            ),
          )
        : sameStatus;
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(campaignRecipients)
        .set(change)
        .where(
          and(
            eq(campaignRecipients.storeId, storeId),
            eq(campaignRecipients.id, id),
            guardedStatus,
            from.providerMessageId ? eq(providerMessageId, from.providerMessageId) : undefined,
            claimedAt ? eq(campaignRecipients.claimedAt, claimedAt) : undefined,
          ),
        )
        .returning({ id: campaignRecipients.id }),
    );
    return row !== undefined;
  }
}
