import { Inject, Injectable } from '@nestjs/common';

import type {
  AdminDataRequest,
  CompleteDataRequestInput,
  CreateDataRequestInput,
  DataRequest,
} from '@dakly/contracts/data-requests';
import type { StoreAccess } from '@dakly/contracts/team';

import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { DAY_MS } from '../platform/time';
import { TeamService } from '../team/team.service';
import { dataRequestError } from './data-requests.errors';
import { DataRequestsRepository, type DataRequestRow } from './data-requests.repository';

export type DataRequestRecord = DataRequestRow;

// Dakly answers a data request within 30 days.
const RESPONSE_DAYS = 30;
const SHOP_LIST_LIMIT = 50;
const QUEUE_LIMIT = 100;

@Injectable()
export class DataRequestsService {
  constructor(
    @Inject(DataRequestsRepository) private readonly repository: DataRequestsRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ContactsService) private readonly contacts: ContactsService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  // Store export and store deletion are the Owner's call, like closing the business. A customer's
  // "delete my data" is passed on by whoever may erase customers.
  async create(
    storeId: string,
    input: CreateDataRequestInput,
    actor: { userId: string; access: StoreAccess },
  ): Promise<DataRequest> {
    const isAllowed =
      input.kind === 'contact_delete'
        ? this.team.canEraseCustomers(actor.access)
        : this.team.canCloseStore(actor.access);
    if (!isAllowed) throw dataRequestError('DATA_REQUEST_DENIED');
    const contactId = input.kind === 'contact_delete' ? input.contactId : null;
    return this.transaction.runLocked(storeId, async () => {
      if (contactId) await this.contacts.getById(storeId, contactId, actor.access);
      if (await this.repository.findOpenDuplicate(storeId, input.kind, contactId))
        throw dataRequestError('DATA_REQUEST_ALREADY_OPEN');
      const row = await this.repository.insert(storeId, {
        kind: input.kind,
        contactId,
        requestedByUserId: actor.userId,
        dueAt: new Date(this.clock.now().getTime() + RESPONSE_DAYS * DAY_MS),
      });
      await this.audit.record(storeId, {
        actor: { kind: 'user', userId: actor.userId },
        action: 'data_request.created',
        entityType: 'data_request',
        entityId: row.id,
        after: { state: input.kind },
      });
      return toDataRequest(row);
    });
  }

  async list(storeId: string): Promise<DataRequest[]> {
    const rows = await this.transaction.run(storeId, () =>
      this.repository.listForStore(storeId, SHOP_LIST_LIMIT),
    );
    return rows.map(toDataRequest);
  }

  queue(status: AdminDataRequest['status'] | undefined): Promise<AdminDataRequest[]> {
    return this.repository.queue(status, QUEUE_LIMIT);
  }

  async storeIdOf(id: string): Promise<string> {
    const storeId = await this.repository.storeIdOf(id);
    if (!storeId) throw dataRequestError('DATA_REQUEST_NOT_FOUND');
    return storeId;
  }

  // The methods below run inside the caller's store transaction, after staff authorization.
  async require(storeId: string, id: string): Promise<DataRequestRow> {
    const row = await this.repository.find(storeId, id);
    if (!row) throw dataRequestError('DATA_REQUEST_NOT_FOUND');
    return row;
  }

  claim(row: DataRequestRow, staffUserId: string): Promise<DataRequestRow> {
    if (row.status !== 'open') throw dataRequestError('DATA_REQUEST_NOT_OPEN');
    return this.repository.update(
      row.storeId,
      row.id,
      { status: 'in_progress', handledByStaffId: staffUserId },
      this.clock.now(),
    );
  }

  reject(row: DataRequestRow, staffUserId: string, reason: string): Promise<DataRequestRow> {
    assertHandler(row, staffUserId);
    const now = this.clock.now();
    return this.repository.update(
      row.storeId,
      row.id,
      { status: 'rejected', note: reason, completedAt: now },
      now,
    );
  }

  complete(
    row: DataRequestRow,
    staffUserId: string,
    input: CompleteDataRequestInput,
  ): Promise<DataRequestRow> {
    assertHandler(row, staffUserId);
    const now = this.clock.now();
    return this.repository.update(
      row.storeId,
      row.id,
      {
        status: 'done',
        note: input.reason,
        identityEvidence: input.identityEvidence,
        retentionException: input.retentionException ?? null,
        completionProof: input.completionProof,
        completedAt: now,
      },
      now,
    );
  }
}

function assertHandler(row: DataRequestRow, staffUserId: string): void {
  if (row.status !== 'in_progress') throw dataRequestError('DATA_REQUEST_NOT_OPEN');
  if (row.handledByStaffId !== staffUserId) throw dataRequestError('DATA_REQUEST_NOT_YOURS');
}

export function toDataRequest(row: DataRequestRow): DataRequest {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    contactId: row.contactId,
    dueAt: row.dueAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    note: row.note,
  };
}
