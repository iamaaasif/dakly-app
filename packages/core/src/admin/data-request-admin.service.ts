import { Inject, Injectable } from '@nestjs/common';

import type {
  AdminDataRequest,
  AdminDataRequestQuery,
  CompleteDataRequestInput,
  DataRequestReasonInput,
} from '@dakly/contracts/data-requests';
import type { StaffIdentity } from '@dakly/contracts/staff-auth';

import { ContactErasureService } from '../contacts/contact-erasure.service';
import {
  DataRequestsService,
  type DataRequestRecord,
} from '../data-requests/data-requests.service';
import { newId } from '../platform/database/new-id';
import { StoreTransaction } from '../platform/database/store-transaction';
import { StoreClosureService } from '../stores/store-closure.service';
import { SupportAuditService } from './support-audit.service';
import { supportError } from './support.errors';
import { SupportService } from './support.service';

type Staff = StaffIdentity & { sessionId: string };
type Call = { staff: Staff; requestId: string; ip: string };

// Staff work a request in three steps: claim it, then complete or reject it. Each step needs a
// reason, and its audit row is committed with the change (ADM-R3). Finishing is limited to the
// staff member who claimed the request, so the identity check and the action share one owner.
@Injectable()
export class DataRequestAdminService {
  constructor(
    @Inject(DataRequestsService) private readonly requests: DataRequestsService,
    @Inject(SupportService) private readonly support: SupportService,
    @Inject(SupportAuditService) private readonly audit: SupportAuditService,
    @Inject(StoreClosureService) private readonly closure: StoreClosureService,
    @Inject(ContactErasureService) private readonly erasure: ContactErasureService,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
  ) {}

  queue(query: AdminDataRequestQuery): Promise<AdminDataRequest[]> {
    return this.requests.queue(query.status);
  }

  async claim(call: Call, input: DataRequestReasonInput): Promise<void> {
    await this.work(call, input.reason, 'claimed', async (row) => {
      await this.requests.claim(row, call.staff.id);
    });
  }

  async reject(call: Call, input: DataRequestReasonInput): Promise<void> {
    await this.work(call, input.reason, 'rejected', async (row) => {
      await this.requests.reject(row, call.staff.id, input.reason);
    });
  }

  async complete(call: Call, input: CompleteDataRequestInput): Promise<void> {
    await this.work(call, input.reason, 'completed', async (row, role) => {
      // Finish the checks first, so a refused request has not erased or closed anything.
      await this.requests.complete(row, call.staff.id, input);
      if (row.kind === 'store_delete') {
        if (role !== 'super_admin') throw supportError('SUPPORT_DENIED');
        await this.closure.closeOnRequest(row.storeId, call.staff.id, input.reason);
      }
      if (row.kind === 'contact_delete' && row.contactId)
        await this.erasure.eraseOnRequest(row.storeId, row.contactId, call.staff.id);
    });
  }

  private async work(
    call: Call,
    reason: string,
    step: string,
    change: (row: DataRequestRecord, role: StaffIdentity['role']) => Promise<void>,
  ): Promise<void> {
    const storeId = await this.requests.storeIdOf(call.requestId);
    await this.transaction.runLocked(storeId, async () => {
      const current = await this.support.authorizeStoreRecovery(storeId, call.staff);
      const row = await this.requests.require(storeId, call.requestId);
      await this.audit.record(storeId, {
        id: newId(),
        actor: { kind: 'staff', staffUserId: call.staff.id },
        action: `data_request.${step}`,
        reason,
        ip: call.ip,
        details: { requestId: row.id, kind: row.kind },
        entityType: 'data_request',
      });
      await change(row, current.role);
    });
  }
}
