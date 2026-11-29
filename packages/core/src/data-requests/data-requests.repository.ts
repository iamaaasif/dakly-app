import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import type { AdminDataRequest } from '@dakly/contracts/data-requests';
import type { Database } from '@dakly/db/client';
import { dataRequests } from '@dakly/db/schema/data-requests';

import { DATABASE } from '../platform/database/database.tokens';
import { newId } from '../platform/database/new-id';
import { TenantDatabase } from '../platform/database/tenant-database';

export type DataRequestRow = typeof dataRequests.$inferSelect;
type DataRequestKind = DataRequestRow['kind'];
type DataRequestStatus = DataRequestRow['status'];
type DataRequestChange = Partial<
  Pick<
    DataRequestRow,
    | 'status'
    | 'handledByStaffId'
    | 'note'
    | 'identityEvidence'
    | 'retentionException'
    | 'completionProof'
    | 'completedAt'
  >
>;

@Injectable()
export class DataRequestsRepository {
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(DATABASE) private readonly global: Database,
  ) {}

  insert(
    storeId: string,
    input: {
      kind: DataRequestKind;
      contactId: string | null;
      requestedByUserId: string;
      dueAt: Date;
    },
  ): Promise<DataRequestRow> {
    return this.database.forStore(storeId, async (tx) => {
      const [row] = await tx
        .insert(dataRequests)
        .values({ id: newId(), storeId, ...input })
        .returning();
      return row!;
    });
  }

  findOpenDuplicate(
    storeId: string,
    kind: DataRequestKind,
    contactId: string | null,
  ): Promise<DataRequestRow | undefined> {
    return this.database.forStore(storeId, async (tx) => {
      const [row] = await tx
        .select()
        .from(dataRequests)
        .where(
          and(
            eq(dataRequests.storeId, storeId),
            eq(dataRequests.kind, kind),
            inArray(dataRequests.status, ['open', 'in_progress']),
            contactId === null ? undefined : eq(dataRequests.contactId, contactId),
          ),
        )
        .limit(1);
      return row;
    });
  }

  listForStore(storeId: string, limit: number): Promise<DataRequestRow[]> {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select()
        .from(dataRequests)
        .where(eq(dataRequests.storeId, storeId))
        .orderBy(desc(dataRequests.createdAt), desc(dataRequests.id))
        .limit(limit),
    );
  }

  find(storeId: string, id: string): Promise<DataRequestRow | undefined> {
    return this.database.forStore(storeId, async (tx) => {
      const [row] = await tx
        .select()
        .from(dataRequests)
        .where(and(eq(dataRequests.storeId, storeId), eq(dataRequests.id, id)))
        .for('update');
      return row;
    });
  }

  update(
    storeId: string,
    id: string,
    change: DataRequestChange,
    now: Date,
  ): Promise<DataRequestRow> {
    return this.database.forStore(storeId, async (tx) => {
      const [row] = await tx
        .update(dataRequests)
        .set({ ...change, updatedAt: now })
        .where(and(eq(dataRequests.storeId, storeId), eq(dataRequests.id, id)))
        .returning();
      return row!;
    });
  }

  // Staff look across shops through a definer function (ADR 0005); it returns request metadata only.
  async queue(status: DataRequestStatus | undefined, limit: number): Promise<AdminDataRequest[]> {
    const result = await this.global.execute<AdminDataRequest>(sql`
      select
        id, store_id as "storeId", store_name as "storeName", kind, status,
        contact_id as "contactId",
        to_char(due_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "dueAt",
        to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt",
        to_char(completed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "completedAt",
        handled_by_staff_id as "handledByStaffId", note,
        identity_evidence as "identityEvidence", retention_exception as "retentionException",
        completion_proof as "completionProof"
      from admin_data_request_queue(${status ?? null}, ${limit})`);
    return result.rows;
  }

  async storeIdOf(id: string): Promise<string | undefined> {
    const result = await this.global.execute<{ storeId: string | null }>(
      sql`select admin_data_request_store(${id}::uuid) as "storeId"`,
    );
    return result.rows[0]?.storeId ?? undefined;
  }
}
