import { Inject, Injectable } from '@nestjs/common';

import type {
  AbuseReportListQuery,
  AbuseReportListResponse,
  AbuseReportResponse,
  FileAbuseReportInput,
  ResolveAbuseReportInput,
} from '@dakly/contracts/abuse-reports';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { AuditService } from '../audit/audit.service';
import { KillSwitchesService } from '../kill-switches/kill-switches.service';
import { NotificationsService } from '../notifications/notifications.service';
import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { StoreTransaction } from '../platform/database/store-transaction';
import { StoresService } from '../stores/stores.service';
import { abuseReportError } from './abuse-reports.errors';
import { AbuseReportsRepository, type AbuseReportRow } from './abuse-reports.repository';
import { StaffAuditService } from './staff-audit.service';
import { StoreSuspensionService } from './store-suspension.service';
import { SupportService } from './support.service';

type StaffAction = { storeId: string; staff: StaffIdentity & { sessionId: string }; ip: string };

const auditActions = {
  dismiss: 'abuse_report.dismissed',
  warn: 'abuse_report.warned',
  pause_sending: 'abuse_report.sending_paused',
  suspend: 'abuse_report.shop_suspended',
} as const satisfies Record<ResolveAbuseReportInput['action'], string>;

@Injectable()
export class AbuseReportsService {
  constructor(
    @Inject(AbuseReportsRepository) private readonly reports: AbuseReportsRepository,
    @Inject(StaffAuditService) private readonly staffAudit: StaffAuditService,
    @Inject(AuditService) private readonly shopAudit: AuditService,
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(KillSwitchesService) private readonly switches: KillSwitchesService,
    @Inject(StoreSuspensionService) private readonly suspension: StoreSuspensionService,
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async list(query: AbuseReportListQuery): Promise<AbuseReportListResponse> {
    const rows = await this.reports.list(query);
    const items = rows.slice(0, query.limit).map(toResponse);
    return { items, nextCursor: rows.length > query.limit ? (items.at(-1)?.id ?? null) : null };
  }

  file(call: StaffAction, input: FileAbuseReportInput): Promise<AbuseReportResponse> {
    return this.transaction.runLocked(call.storeId, async () => {
      await this.support.authorizeAbuseReportFiling(call.storeId, call.staff);
      await this.stores.status(call.storeId);
      const id = newId();
      await this.record(call, id, 'abuse_report.filed', input.description);
      return toResponse(await this.reports.file(call.storeId, id, call.staff.id, input));
    });
  }

  resolve(
    call: StaffAction,
    reportId: string,
    input: ResolveAbuseReportInput,
  ): Promise<AbuseReportResponse> {
    const { storeId, staff } = call;
    return this.transaction.runLocked(storeId, async () => {
      await this.support.authorizeAbuseReportReview(storeId, staff);
      const status = await this.reports.lockStatus(storeId, reportId);
      if (!status) throw abuseReportError('ABUSE_REPORT_NOT_FOUND');
      if (status !== 'open') throw abuseReportError('ABUSE_REPORT_ALREADY_RESOLVED');
      const action = auditActions[input.action];
      await this.record(call, reportId, action, input.reason);
      await this.apply(call, reportId, input);
      if (input.action !== 'dismiss') {
        await this.shopAudit.record(storeId, {
          actor: { kind: 'staff', staffUserId: staff.id },
          action,
          entityType: 'store',
          entityId: storeId,
          ip: call.ip,
        });
      }
      return toResponse(
        await this.reports.resolve(storeId, reportId, {
          status: input.action === 'dismiss' ? 'dismissed' : 'actioned',
          handledByStaffId: staff.id,
          resolution: input.reason,
          resolvedAt: this.clock.now(),
        }),
      );
    });
  }

  private async apply(
    call: StaffAction,
    reportId: string,
    input: ResolveAbuseReportInput,
  ): Promise<void> {
    const { storeId, staff, ip } = call;
    switch (input.action) {
      case 'dismiss':
        return;
      case 'warn': {
        const warned = await this.notifications.notifyOwner(storeId, {
          type: 'abuse_report.warning',
          category: 'security',
          dedupeKey: `abuse-warning:${reportId}`,
          title: 'Warning from Dakly',
          body: input.message,
        });
        if (!warned) throw abuseReportError('ABUSE_WARNING_NO_RECIPIENT');
        return;
      }
      case 'pause_sending':
        await this.stores.status(storeId);
        await this.switches.change({
          id: newId(),
          staffUserId: staff.id,
          feature: 'campaign_sending',
          storeId,
          paused: true,
          reason: input.reason,
          ip,
        });
        return;
      case 'suspend':
        await this.suspension.change({ ...call, status: 'suspended', input });
    }
  }

  private record(call: StaffAction, reportId: string, action: string, reason: string) {
    return this.staffAudit.recordForStore(call.storeId, {
      actor: { kind: 'staff', staffUserId: call.staff.id },
      action,
      targetType: 'abuse_report',
      targetId: reportId,
      reason,
      ip: call.ip,
    });
  }
}

function toResponse({ createdAt, resolvedAt, ...row }: AbuseReportRow): AbuseReportResponse {
  return {
    ...row,
    createdAt: createdAt.toISOString(),
    resolvedAt: resolvedAt?.toISOString() ?? null,
  };
}
