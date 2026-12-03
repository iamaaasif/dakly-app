import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, exists, isNull, lt, sql } from 'drizzle-orm';

import type { FollowUpPageQuery } from '@dakly/contracts/customer-follow-ups';
import { contacts } from '@dakly/db/schema/contacts';
import { tasks } from '@dakly/db/schema/tasks';

import type { Transaction } from '../platform/database/scoped-transactions';
import { TenantDatabase } from '../platform/database/tenant-database';

const columns = {
  id: tasks.id,
  title: tasks.title,
  status: tasks.status,
  dueAt: tasks.dueAt,
  doneAt: tasks.doneAt,
  assigneeUserId: tasks.assigneeUserId,
};

type NewFollowUp = Pick<
  typeof tasks.$inferInsert,
  'contactId' | 'title' | 'source' | 'dueAt' | 'assigneeUserId' | 'createdByUserId'
>;
export type FollowUpChanges = Pick<
  typeof tasks.$inferInsert,
  'status' | 'dueAt' | 'doneAt' | 'assigneeUserId' | 'updatedAt'
>;

@Injectable()
export class ContactFollowUpsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  list(storeId: string, contactId: string, query: FollowUpPageQuery) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(columns)
        .from(tasks)
        .where(
          and(
            eq(tasks.storeId, storeId),
            eq(tasks.contactId, contactId),
            exists(liveContact(tx, storeId, contactId)),
            query.cursor ? lt(tasks.id, query.cursor) : undefined,
          ),
        )
        .orderBy(desc(tasks.id))
        .limit(query.limit + 1),
    );
  }

  async create(storeId: string, contactId: string, input: Omit<NewFollowUp, 'contactId'>) {
    return this.database.forStore(storeId, async (tx) => {
      const [contact] = await liveContact(tx, storeId, contactId).for('share');
      if (!contact) return undefined;
      const [row] = await tx
        .insert(tasks)
        .values({ ...input, storeId, contactId })
        .returning(columns);
      return row;
    });
  }

  async find(storeId: string, contactId: string, followUpId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(columns)
        .from(tasks)
        .where(
          and(
            followUpKey(storeId, contactId, followUpId),
            exists(liveContact(tx, storeId, contactId)),
          ),
        )
        .limit(1),
    );
    return row;
  }

  async change(
    storeId: string,
    key: { contactId: string; followUpId: string; assignedUserId?: string },
    updates: FollowUpChanges,
  ) {
    const { contactId, followUpId, assignedUserId } = key;
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(tasks)
        .set(updates)
        .where(
          and(
            followUpKey(storeId, contactId, followUpId),
            eq(tasks.status, 'open'),
            assignedUserId ? eq(tasks.assigneeUserId, assignedUserId) : undefined,
            exists(liveContact(tx, storeId, contactId)),
          ),
        )
        .returning(columns),
    );
    return row;
  }
}

function followUpKey(storeId: string, contactId: string, followUpId: string) {
  return and(eq(tasks.storeId, storeId), eq(tasks.contactId, contactId), eq(tasks.id, followUpId));
}

function liveContact(tx: Transaction, storeId: string, contactId: string) {
  return tx
    .select({ present: sql<number>`1` })
    .from(contacts)
    .where(
      and(eq(contacts.storeId, storeId), eq(contacts.id, contactId), isNull(contacts.deletedAt)),
    );
}
