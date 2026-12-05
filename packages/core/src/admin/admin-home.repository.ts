import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import type { AssignedAdminRequest, CompanyMetrics } from '@dakly/contracts/admin-home';
import type { CompanyReportMetrics } from '@dakly/contracts/company-reports';
import type { Database } from '@dakly/db/client';

import { DATABASE } from '../platform/database/database.tokens';

type OperationCounts = {
  failed_renewals: string | null;
  open_reconciliation_items: string | null;
  open_abuse_reports: string | null;
  ai_cost_micro_usd: string | null;
};

@Injectable()
export class AdminHomeRepository {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async currentCompanyMetrics(from: Date, asOf: Date, billing = true): Promise<CompanyMetrics> {
    const { signUps, newPayingShops, mrrPoisha } = await this.companyReport(from, asOf, billing);
    return { signUps, newPayingShops, mrrPoisha };
  }

  async companyReport(from: Date, asOf: Date, billing: boolean): Promise<CompanyReportMetrics> {
    const { rows } = await this.database.execute<{
      sign_ups: string;
      new_paying_shops: string;
      mrr_poisha: string | null;
      paying_shops: string;
      active_trials: string;
    }>(sql`
      select sign_ups, new_paying_shops, mrr_poisha, paying_shops, active_trials
      from public.admin_company_report(${from.toISOString()}::timestamptz, ${asOf.toISOString()}::timestamptz, ${billing})
    `);
    const [row] = rows;
    if (!row) throw new Error('Company report returned no aggregate row');
    return {
      signUps: Number(row.sign_ups),
      newPayingShops: Number(row.new_paying_shops),
      mrrPoisha: row.mrr_poisha === null ? null : Number(row.mrr_poisha),
      payingShops: Number(row.paying_shops),
      activeTrials: Number(row.active_trials),
    };
  }

  async historicalCompanyReport(from: Date, until: Date, billing: boolean) {
    const {
      rows: [row],
    } = await this.database.execute<{
      sign_ups: string;
      new_paying_shops: string;
    }>(sql`
      select sign_ups, new_paying_shops
      from public.admin_company_report_history(${from.toISOString()}::timestamptz, ${until.toISOString()}::timestamptz, ${billing})
    `);
    if (!row) throw new Error('Historical company report returned no aggregate row');
    return { signUps: Number(row.sign_ups), newPayingShops: Number(row.new_paying_shops) };
  }

  async operations(input: {
    from: Date;
    asOf: Date;
    unconfirmedBefore: Date;
    renewals: boolean;
    reconciliation: boolean;
    abuse: boolean;
    aiCost: boolean;
  }) {
    const { rows } = await this.database.execute<OperationCounts>(sql`
      select failed_renewals, open_reconciliation_items, open_abuse_reports, ai_cost_micro_usd
      from public.admin_home_operations(
        ${input.from.toISOString()}::timestamptz, ${input.asOf.toISOString()}::timestamptz,
        ${input.unconfirmedBefore.toISOString()}::timestamptz,
        ${input.renewals}, ${input.reconciliation}, ${input.abuse}, ${input.aiCost}
      )
    `);
    const [row] = rows;
    if (!row) throw new Error('Admin home report returned no aggregate row');
    return {
      failedRenewals: row.failed_renewals === null ? undefined : Number(row.failed_renewals),
      openReconciliationItems:
        row.open_reconciliation_items === null ? undefined : Number(row.open_reconciliation_items),
      openAbuseReports:
        row.open_abuse_reports === null ? undefined : Number(row.open_abuse_reports),
      aiCostMicroUsd: row.ai_cost_micro_usd === null ? undefined : Number(row.ai_cost_micro_usd),
    };
  }

  async assignedRequests(staffId: string): Promise<AssignedAdminRequest[]> {
    const { rows } = await this.database.execute<AssignedAdminRequest>(sql`
      select id, kind, to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "dueAt"
      from public.admin_home_assigned_requests(${staffId}::uuid)
    `);
    return rows;
  }
}
