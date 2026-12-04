import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, like, lt } from 'drizzle-orm';

import {
  announcementSchema,
  type Announcement,
  type AnnouncementsQuery,
} from '@dakly/contracts/admin-announcements';
import { platformSettings, staffAuditLog } from '@dakly/db/schema/admin';
import { plans } from '@dakly/db/schema/billing';

import type { Transaction } from '../platform/database/scoped-transactions';
import { StaffDatabase } from '../platform/database/staff-database';

type Actor = { staffId: string; ip: string; reason: string };
const prefix = 'announcement:';

@Injectable()
export class AdminAnnouncementsRepository {
  constructor(@Inject(StaffDatabase) private readonly database: StaffDatabase) {}

  list(staffId: string, { cursor, limit }: AnnouncementsQuery) {
    return this.database.forStaff(staffId, async (tx) => {
      const rows = await tx
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(
          and(
            like(platformSettings.key, `${prefix}%`),
            cursor ? lt(platformSettings.key, prefix + cursor) : undefined,
          ),
        )
        .orderBy(desc(platformSettings.key))
        .limit(limit + 1);
      return rows.map(({ value }) => announcementSchema.parse(value));
    });
  }

  plans(staffId: string) {
    return this.database.forStaff(staffId, (tx) =>
      tx
        .select({ id: plans.id, name: plans.name })
        .from(plans)
        .where(eq(plans.kind, 'plan'))
        .orderBy(plans.position, plans.name, plans.id),
    );
  }

  create(announcement: Announcement, actor: Actor) {
    return this.database.forStaff(actor.staffId, async (tx) => {
      await record(tx, actor, {
        action: 'announcement.scheduled',
        before: null,
        after: announcement,
      });
      await tx.insert(platformSettings).values({
        key: prefix + announcement.id,
        value: announcement,
        updatedByStaffId: actor.staffId,
      });
      return announcement;
    });
  }

  cancel(id: string, cancelledAt: Date, actor: Actor) {
    return this.database.forStaff(actor.staffId, async (tx) => {
      const [row] = await tx
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(eq(platformSettings.key, prefix + id))
        .for('update');
      if (!row) return undefined;
      const before = announcementSchema.parse(row.value);
      if (before.cancelledAt) return before;
      const after = { ...before, cancelledAt: cancelledAt.toISOString() };
      await record(tx, actor, { action: 'announcement.cancelled', before, after });
      await tx
        .update(platformSettings)
        .set({
          value: after,
          updatedByStaffId: actor.staffId,
          updatedAt: cancelledAt,
        })
        .where(eq(platformSettings.key, prefix + id));
      return after;
    });
  }
}

function record(
  tx: Transaction,
  { staffId, ip, reason }: Actor,
  {
    action,
    before,
    after,
  }: {
    action: 'announcement.scheduled' | 'announcement.cancelled';
    before: Announcement | null;
    after: Announcement;
  },
) {
  return tx.insert(staffAuditLog).values({
    staffUserId: staffId,
    action,
    ip,
    reason,
    targetType: 'announcement',
    targetId: after.id,
    actionDetails: { before, after },
  });
}
