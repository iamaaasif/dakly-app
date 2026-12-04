import { Inject, Injectable } from '@nestjs/common';

import type { AuditEntry } from '@dakly/contracts/audit';
import type {
  CloseStoreInput,
  StoreAvailabilityResponse,
  StoreClosureResponse,
} from '@dakly/contracts/stores';
import type { StoreAccess } from '@dakly/contracts/team';

import { AuditService } from '../audit/audit.service';
import { BillingService } from '../billing/billing.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { DAY_MS } from '../platform/time';
import { TeamService } from '../team/team.service';
import { StoreClosureRepository } from './store-closure.repository';
import { storeError } from './stores.errors';

const CLOSURE_DAYS = 30;

@Injectable()
export class StoreClosureService {
  constructor(
    @Inject(StoreClosureRepository) private readonly repository: StoreClosureRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(BillingService) private readonly billing: BillingService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  async status(storeId: string, access: StoreAccess): Promise<StoreAvailabilityResponse> {
    const store = await this.repository.find(storeId);
    if (!store) throw storeError('STORE_NOT_FOUND');
    if (store.status === 'suspended') {
      return {
        status: 'suspended',
        deleteAfter: null,
        suspendedReason: this.team.canCloseStore(access) ? store.suspendedReason : null,
      };
    }
    return toResponse(store.status, store.deleteAfter);
  }

  // Callers hold the store lock so recovery and checkout use the same ordering.
  async subscriptionPaymentWindow(storeId: string) {
    const store = await this.repository.find(storeId);
    if (!store || store.status === 'closing') return { accepting: false } as const;
    const recovery = await this.audit.history(storeId, {
      entityType: 'store',
      entityId: storeId,
      action: 'store.closure_undone',
    });
    return { accepting: true, after: recovery.at(-1)?.createdAt } as const;
  }

  async close(
    storeId: string,
    input: CloseStoreInput,
    actor: { userId: string; access: StoreAccess },
  ): Promise<StoreClosureResponse> {
    if (!this.team.canCloseStore(actor.access)) throw storeError('STORE_CLOSE_DENIED');
    return this.transaction.runLocked(storeId, async () => {
      const store = await this.repository.find(storeId);
      if (!store) throw storeError('STORE_NOT_FOUND');
      if (input.storeName !== store.name) throw storeError('STORE_CLOSE_NAME_MISMATCH');
      // Closing twice returns the first deadline instead of moving it.
      if (store.status === 'closing') return toResponse(store.status, store.deleteAfter);
      if (store.status !== 'active') throw storeError('STORE_CLOSE_NOT_ALLOWED');
      return this.startClosure(storeId, { kind: 'user', userId: actor.userId });
    });
  }

  // Staff close a store the Owner asked to delete through a data request.
  closeOnRequest(
    storeId: string,
    staffUserId: string,
    reason: string,
  ): Promise<StoreClosureResponse> {
    return this.transaction.runLocked(storeId, async () => {
      const store = await this.repository.find(storeId);
      if (!store) throw storeError('STORE_NOT_FOUND');
      if (store.status === 'closing') return toResponse(store.status, store.deleteAfter);
      if (store.status !== 'active') throw storeError('STORE_CLOSE_NOT_ALLOWED');
      return this.startClosure(storeId, { kind: 'staff', staffUserId }, reason);
    });
  }

  private async startClosure(
    storeId: string,
    actor: AuditEntry['actor'],
    reason?: string,
  ): Promise<StoreClosureResponse> {
    const now = this.clock.now();
    const deleteAfter = new Date(now.getTime() + CLOSURE_DAYS * DAY_MS);
    await this.repository.markClosing(storeId, deleteAfter, now);
    await this.billing.stopForClosure(storeId);
    await this.audit.record(storeId, {
      actor,
      action: 'store.closure_requested',
      entityType: 'store',
      entityId: storeId,
      before: { state: 'active' },
      after: { state: 'closing' },
      reason,
    });
    return toResponse('closing', deleteAfter);
  }

  // Support undoes a closure inside the 30 days. The subscription stays read only until the
  // Owner picks a plan again.
  reopen(storeId: string, staffUserId: string, reason: string): Promise<StoreClosureResponse> {
    return this.transaction.runLocked(storeId, async () => {
      const isReopened = await this.repository.markActive(storeId, this.clock.now());
      if (!isReopened) throw storeError('STORE_REOPEN_NOT_ALLOWED');
      await this.audit.record(storeId, {
        actor: { kind: 'staff', staffUserId },
        action: 'store.closure_undone',
        entityType: 'store',
        entityId: storeId,
        before: { state: 'closing' },
        after: { state: 'active' },
        reason,
      });
      return { status: 'active', deleteAfter: null };
    });
  }
}

function toResponse(status: string, deleteAfter: Date | null): StoreClosureResponse {
  return status === 'closing' && deleteAfter
    ? { status: 'closing', deleteAfter: deleteAfter.toISOString() }
    : { status: 'active', deleteAfter: null };
}
