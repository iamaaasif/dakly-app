import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import type { AssignedAdminRequest, CompanyMetrics } from '@dakly/contracts/admin-home';
import type { CompanyReportMetrics, MeasuredCompanyMonth } from '@dakly/contracts/company-reports';
import type { Database } from '@dakly/db/client';

import { DATABASE } from '../platform/database/database.tokens';

type OperationCounts = {
  failed_renewals: string | null;
  open_reconciliation_items: string | null;
  open_abuse_reports: string | null;
  ai_cost_micro_usd: string | null;
};

type MeasuredMonthRow = {
  coverage_start: string | null;
  paying_shops: string | null;
  active_trials: string | null;
  mrr_poisha: string | null;
  churned_shops: string | null;
  starting_paying_shops: string | null;
  trial_ends: string | null;
  trial_conversions: string | null;
  activation_sign_ups: string | null;
  activated_shops: string | null;
};

function measuredCompanyMonth(row: MeasuredMonthRow): MeasuredCompanyMonth | undefined {
  if (!row.coverage_start) return;
  return {
    coverageStartedAt: row.coverage_start,
    monthEnd:
      row.paying_shops === null
        ? null
        : {
            payingShops: Number(row.paying_shops),
            activeTrials: Number(row.active_trials),
            mrrPoisha: row.mrr_poisha === null ? null : Number(row.mrr_poisha),
          },
    churn:
      row.starting_paying_shops === null
        ? null
        : {
            startingPayingShops: Number(row.starting_paying_shops),
            churnedShops: Number(row.churned_shops),
          },
    trialConversion:
      row.trial_ends === null
        ? null
        : {
            trialEnds: Number(row.trial_ends),
            trialConversions: Number(row.trial_conversions),
          },
    activation:
      row.activation_sign_ups === null
        ? null
        : {
            signUps: Number(row.activation_sign_ups),
            activatedShops: Number(row.activated_shops),
          },
  };
}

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

  async historicalCompanyReport(from: Date, until: Date, billing: boolean, now: Date) {
    const fromTime = from.toISOString();
    const untilTime = until.toISOString();
    const {
      rows: [row],
    } = await this.database.execute<
      MeasuredMonthRow & {
        sign_ups: string;
        new_paying_shops: string;
      }
    >(sql`
      select history.sign_ups, history.new_paying_shops,
        case when measured.coverage_start < ${untilTime}::timestamptz then
          to_char(measured.coverage_start at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
        end as coverage_start, measured.paying_shops, measured.active_trials, measured.mrr_poisha,
        measured.churned_shops, measured.starting_paying_shops, measured.trial_ends,
        measured.trial_conversions, measured.activation_sign_ups, measured.activated_shops
      from public.admin_company_report_history(${fromTime}::timestamptz, ${untilTime}::timestamptz, ${billing}) as history
      cross join public.admin_measured_company_month(${fromTime}::timestamptz, ${untilTime}::timestamptz,
        ${now.toISOString()}::timestamptz, ${billing}) as measured
    `);
    if (!row) throw new Error('Historical company report returned no aggregate row');
    return {
      signUps: Number(row.sign_ups),
      newPayingShops: Number(row.new_paying_shops),
      measured: measuredCompanyMonth(row),
    };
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
