import { Inject, Injectable } from '@nestjs/common';
import { and, count, desc, eq, inArray, sql } from 'drizzle-orm';

import type { AbuseReportListQuery, FileAbuseReportInput } from '@dakly/contracts/abuse-reports';
import type { Database } from '@dakly/db/client';
import { abuseReports } from '@dakly/db/schema/admin';

import { DATABASE } from '../platform/database/database.tokens';
import { TenantDatabase } from '../platform/database/tenant-database';

const columns = {
  id: abuseReports.id,
  storeId: abuseReports.storeId,
  source: abuseReports.source,
  category: abuseReports.category,
  status: abuseReports.status,
  description: abuseReports.description,
  reportedByStaffId: abuseReports.reportedByStaffId,
  handledByStaffId: abuseReports.handledByStaffId,
  resolution: abuseReports.resolution,
  resolvedAt: abuseReports.resolvedAt,
  createdAt: abuseReports.createdAt,
};

export type AbuseReportRow = Pick<typeof abuseReports.$inferSelect, keyof typeof columns>;

type Decision = {
  status: 'dismissed' | 'actioned';
  handledByStaffId: string;
  resolution: string;
  resolvedAt: Date;
};

@Injectable()
export class AbuseReportsRepository {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(TenantDatabase) private readonly tenant: TenantDatabase,
  ) {}

  // The staff-only queue is global and keeps records of deleted shops.
  list({ storeId, status, source, category, cursor, limit }: AbuseReportListQuery) {
    const boundary = cursor
      ? sql`(${abuseReports.createdAt}, ${abuseReports.id}) <
          (select created_at, id from abuse_reports where id = ${cursor})`
      : undefined;
    return this.database
      .select(columns)
      .from(abuseReports)
      .where(
        and(
          storeId ? eq(abuseReports.storeId, storeId) : undefined,
          status ? eq(abuseReports.status, status) : undefined,
          source ? eq(abuseReports.source, source) : undefined,
          category ? eq(abuseReports.category, category) : undefined,
          boundary,
        ),
      )
      .orderBy(desc(abuseReports.createdAt), desc(abuseReports.id))
      .limit(limit + 1);
  }

  countOpenByShop(storeIds: string[]) {
    return this.database
      .select({ storeId: abuseReports.storeId, total: count() })
      .from(abuseReports)
      .where(and(eq(abuseReports.status, 'open'), inArray(abuseReports.storeId, storeIds)))
      .groupBy(abuseReports.storeId);
  }

  async file(storeId: string, id: string, staffId: string, input: FileAbuseReportInput) {
    const [row] = await this.tenant.inTransaction(storeId, (tx) =>
      tx
        .insert(abuseReports)
        .values({ ...input, id, storeId, source: 'staff', reportedByStaffId: staffId })
        .returning(columns),
    );
    if (!row) throw new Error('Abuse report insert returned no row');
    return row;
  }

  async lockStatus(storeId: string, reportId: string) {
    const [row] = await this.tenant.inTransaction(storeId, (tx) =>
      tx
        .select({ status: abuseReports.status })
        .from(abuseReports)
        .where(and(eq(abuseReports.storeId, storeId), eq(abuseReports.id, reportId)))
        .for('update'),
    );
    return row?.status;
  }

  async resolve(storeId: string, reportId: string, decision: Decision) {
    const [row] = await this.tenant.inTransaction(storeId, (tx) =>
      tx
        .update(abuseReports)
        .set({ ...decision, updatedAt: decision.resolvedAt })
        .where(and(eq(abuseReports.storeId, storeId), eq(abuseReports.id, reportId)))
        .returning(columns),
    );
    if (!row) throw new Error('Locked abuse report update returned no row');
    return row;
  }
}
