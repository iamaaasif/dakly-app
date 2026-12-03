import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';

import type { FollowUpQueueQuery } from '@dakly/contracts/customer-follow-up-queue';
import { contacts } from '@dakly/db/schema/contacts';
import { tasks } from '@dakly/db/schema/tasks';

import { TenantDatabase } from '../platform/database/tenant-database';

type CalendarDay = { day: string; timeZone: string };
const dueSort = sql`coalesce(${tasks.dueAt}, 'infinity'::timestamptz)`;

@Injectable()
export class ContactFollowUpQueueRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  list(storeId: string, query: FollowUpQueueQuery, calendar: CalendarDay) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          id: tasks.id,
          contactId: contacts.id,
          customerName: contacts.name,
          assigneeUserId: tasks.assigneeUserId,
          title: tasks.title,
          dueAt: tasks.dueAt,
          cursorDueAt: sql<
            string | null
          >`to_char(${tasks.dueAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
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
            dayFilter(query.bucket, calendar),
            afterCursor(query.cursor),
          ),
        )
        .orderBy(asc(dueSort), asc(tasks.id))
        .limit(query.limit + 1),
    );
  }
}

function dayFilter(bucket: FollowUpQueueQuery['bucket'], { day, timeZone }: CalendarDay) {
  const start = sql`(${day}::date::timestamp at time zone ${timeZone})`;
  const end = sql`((${day}::date + 1)::timestamp at time zone ${timeZone})`;
  if (bucket === 'overdue') return sql`${tasks.dueAt} < ${start}`;
  if (bucket === 'upcoming') return or(sql`${tasks.dueAt} >= ${end}`, isNull(tasks.dueAt));
  return sql`${tasks.dueAt} >= ${start} and ${tasks.dueAt} < ${end}`;
}

function afterCursor(cursor: FollowUpQueueQuery['cursor']) {
  if (!cursor) return undefined;
  const [dueAt, id] = cursor.split('|');
  const after = dueAt === 'none' ? 'infinity' : dueAt;
  return sql`(${dueSort}, ${tasks.id}) > (${after}::timestamptz, ${id}::uuid)`;
}
