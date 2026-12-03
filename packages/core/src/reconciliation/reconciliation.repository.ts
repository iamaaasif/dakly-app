import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, lt, sql } from 'drizzle-orm';

import type {
  SettlementLineActionInput,
  UnconfirmedSettlementResponse,
} from '@dakly/contracts/admin-reconciliation';
import type { Database } from '@dakly/db/client';
import { staffAuditLog } from '@dakly/db/schema/admin';
import { gatewaySettlementLines as lines } from '@dakly/db/schema/payments';

import { DATABASE } from '../platform/database/database.tokens';
import type { Transaction } from '../platform/database/scoped-transactions';
import { StaffDatabase } from '../platform/database/staff-database';
import { TenantDatabase } from '../platform/database/tenant-database';
import { reconciliationError } from './reconciliation.errors';

export type SettlementLine = typeof lines.$inferSelect;
export const openStatuses = ['unmatched', 'escalated'] as const;
type AuditDetails = {
  auditId: string;
  staffUserId: string;
  reason: string;
  ip: string;
  match?: { storeId: string; paymentIntentId: string };
};
type UnconfirmedPayment = UnconfirmedSettlementResponse['payments'][number];

@Injectable()
export class ReconciliationRepository {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(StaffDatabase) private readonly staff: StaffDatabase,
    @Inject(TenantDatabase) private readonly tenants: TenantDatabase,
  ) {}

  // Settlement lines hold Dakly's own gateway money, not shop data, so they have no row security.
  openLines(limit: number): Promise<SettlementLine[]> {
    return this.database
      .select()
      .from(lines)
      .where(inArray(lines.status, [...openStatuses]))
      .orderBy(asc(lines.settlementDate), asc(lines.id))
      .limit(limit);
  }

  matchedLines(after: string | undefined, limit: number): Promise<SettlementLine[]> {
    return this.database
      .select()
      .from(lines)
      .where(
        and(
          eq(lines.status, 'matched'),
          isNotNull(lines.paymentIntentId),
          after ? lt(lines.id, after) : undefined,
        ),
      )
      .orderBy(desc(lines.id))
      .limit(limit);
  }

  async findLine(lineId: string): Promise<SettlementLine | undefined> {
    const [line] = await this.database.select().from(lines).where(eq(lines.id, lineId));
    return line;
  }

  async liveBillingStore(paymentIntentId: string): Promise<string | null> {
    const { rows } = await this.database.execute<{ store_id: string | null }>(
      sql`select live_billing_payment_store(${paymentIntentId}) as store_id`,
    );
    return rows[0]?.store_id ?? null;
  }

  async unconfirmedPayments(before: Date, after: string | undefined, limit: number) {
    const { rows } = await this.database.execute<{
      id: string;
      store_id: string;
      gateway: UnconfirmedPayment['gateway'];
      gateway_transaction_id: string | null;
      amount_poisha: string;
      succeeded_at: Date;
    }>(sql`select id, store_id, gateway, gateway_transaction_id, amount_poisha, succeeded_at
      from unconfirmed_settlement_payments(${before}, ${after ?? null}, ${limit})`);
    return rows.map((row): UnconfirmedPayment => ({
      id: row.id,
      storeId: row.store_id,
      gateway: row.gateway,
      gatewayTransactionId: row.gateway_transaction_id,
      amountPoisha: Number(row.amount_poisha),
      succeededAt: new Date(row.succeeded_at).toISOString(),
    }));
  }

  auditMatch(storeId: string, line: SettlementLine, audit: AuditDetails) {
    return this.tenants.inTransaction(storeId, (tx) => writeAudit(tx, line, 'matched', audit));
  }

  markMatched(storeId: string, line: SettlementLine, audit: AuditDetails, now: Date) {
    return this.tenants.inTransaction(storeId, (tx) =>
      updateLine(tx, line, { ...audit, status: 'matched', now }),
    );
  }

  // The audit row goes in first (D28); a line that is no longer open rolls it back.
  close(input: {
    auditId: string;
    staffUserId: string;
    lineId: string;
    change: SettlementLineActionInput;
    ip: string;
    now: Date;
  }): Promise<SettlementLine> {
    return this.staff.forStaff(input.staffUserId, async (tx) => {
      const [line] = await tx.select().from(lines).where(eq(lines.id, input.lineId));
      if (!line) throw reconciliationError('SETTLEMENT_LINE_NOT_FOUND');
      const { action, reason } = input.change;
      const audit = { ...input, reason };
      await writeAudit(tx, line, action, audit);
      return updateLine(tx, line, { ...audit, status: action });
    });
  }
}

function writeAudit(
  tx: Transaction,
  line: SettlementLine,
  action: SettlementLine['status'],
  audit: AuditDetails,
) {
  const { match } = audit;
  return tx.insert(staffAuditLog).values({
    id: audit.auditId,
    staffUserId: audit.staffUserId,
    action: `settlement_line.${action}`,
    targetType: 'settlement_line',
    targetId: line.id,
    storeId: match?.storeId,
    reason: audit.reason,
    actionDetails: {
      gateway: line.gateway,
      gatewayTransactionId: line.gatewayTransactionId,
      ...(match ? { paymentIntentId: match.paymentIntentId } : {}),
    },
    ip: audit.ip,
  });
}

async function updateLine(
  tx: Transaction,
  line: SettlementLine,
  change: AuditDetails & { status: SettlementLine['status']; now: Date },
): Promise<SettlementLine> {
  const { status, now, match } = change;
  const [updated] = await tx
    .update(lines)
    .set({
      status,
      paymentIntentId: match?.paymentIntentId,
      note: change.reason,
      matchedByStaffId: change.staffUserId,
      matchedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(lines.id, line.id),
        eq(lines.amountPoisha, line.amountPoisha),
        eq(lines.gateway, line.gateway),
        eq(lines.gatewayTransactionId, line.gatewayTransactionId),
        inArray(lines.status, [...openStatuses]),
      ),
    )
    .returning();
  if (!updated) throw reconciliationError('SETTLEMENT_LINE_NOT_OPEN');
  return updated;
}
