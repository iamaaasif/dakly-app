import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, gte, isNotNull, isNull, lte } from 'drizzle-orm';

import { contacts } from '@dakly/db/schema/contacts';
import { tasks } from '@dakly/db/schema/tasks';

import { TenantDatabase } from '../platform/database/tenant-database';

export const followUpReminderPageSize = 100;

@Injectable()
export class ContactFollowUpRemindersRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  dueAssigned(storeId: string, range: { start: Date; end: Date }, after: string | null) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: tasks.id,
          contactId: contacts.id,
          dueAt: tasks.dueAt,
          assigneeUserId: tasks.assigneeUserId,
        })
        .from(tasks)
        .innerJoin(
          contacts,
          and(eq(contacts.storeId, tasks.storeId), eq(contacts.id, tasks.contactId)),
        )
        .where(
          and(
            eq(tasks.storeId, storeId),
            eq(tasks.status, 'open'),
            isNull(contacts.deletedAt),
            isNotNull(tasks.assigneeUserId),
            gte(tasks.dueAt, range.start),
            lte(tasks.dueAt, range.end),
            after ? gt(tasks.id, after) : undefined,
          ),
        )
        .orderBy(asc(tasks.id))
        .limit(followUpReminderPageSize)
        .for('update', { of: [tasks, contacts], skipLocked: true }),
    );
  }
}
