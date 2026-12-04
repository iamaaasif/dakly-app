import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';

import { staffAuditLog, staffChallenges, staffSessions, staffUsers } from '@dakly/db/schema/admin';

import { StaffDatabase } from '../platform/database/staff-database';

export type StaffAccount = Pick<
  typeof staffUsers.$inferSelect,
  'id' | 'role' | 'status' | 'enrolledAt' | 'accessSubject'
>;

@Injectable()
export class StaffLifecycleRepository {
  constructor(@Inject(StaffDatabase) private readonly database: StaffDatabase) {}

  lockAccounts(actorId: string, targetId: string): Promise<StaffAccount[]> {
    return this.database.inTransaction(actorId, async (tx) => {
      // Any operation that can remove an active super admin must take this lock first.
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended('staff-account-lifecycle', 0))`,
      );
      return tx
        .select({
          id: staffUsers.id,
          role: staffUsers.role,
          status: staffUsers.status,
          enrolledAt: staffUsers.enrolledAt,
          accessSubject: staffUsers.accessSubject,
        })
        .from(staffUsers)
        .where(inArray(staffUsers.id, [actorId, targetId]))
        .orderBy(staffUsers.id)
        .for('update');
    });
  }

  session(actorId: string, sessionId: string) {
    return this.database.inTransaction(actorId, async (tx) => {
      const [session] = await tx
        .select({
          revokedAt: staffSessions.revokedAt,
          expiresAt: staffSessions.expiresAt,
          lastSeenAt: staffSessions.lastSeenAt,
        })
        .from(staffSessions)
        .where(and(eq(staffSessions.staffUserId, actorId), eq(staffSessions.id, sessionId)));
      return session;
    });
  }

  hasOtherEnrolledSuperAdmin(actorId: string, targetId: string): Promise<boolean> {
    return this.database.inTransaction(actorId, async (tx) => {
      const [other] = await tx
        .select({ id: staffUsers.id })
        .from(staffUsers)
        .where(
          and(
            ne(staffUsers.id, targetId),
            eq(staffUsers.role, 'super_admin'),
            eq(staffUsers.status, 'active'),
            isNotNull(staffUsers.enrolledAt),
            isNotNull(staffUsers.accessSubject),
          ),
        )
        .limit(1);
      return Boolean(other);
    });
  }

  disable(
    actorId: string,
    target: StaffAccount,
    {
      reason,
      ip,
      now,
    }: {
      reason: string;
      ip: string;
      now: Date;
    },
  ) {
    return this.database.inTransaction(actorId, async (tx) => {
      await tx.insert(staffAuditLog).values({
        staffUserId: actorId,
        action: 'staff.disabled',
        targetType: 'staff_user',
        targetId: target.id,
        reason,
        ip,
        actionDetails: {
          before: { role: target.role, status: target.status },
          after: { role: target.role, status: 'disabled' },
        },
        createdAt: now,
      });
      // The status change also revokes sessions, consumes challenges, and ends support grants.
      await tx
        .update(staffUsers)
        .set({ status: 'disabled', updatedAt: now })
        .where(eq(staffUsers.id, target.id));
    });
  }

  changeRole(
    actorId: string,
    target: StaffAccount,
    {
      role,
      reason,
      ip,
      now,
    }: { role: StaffAccount['role']; reason: string; ip: string; now: Date },
  ) {
    return this.database.inTransaction(actorId, async (tx) => {
      await tx.insert(staffAuditLog).values({
        staffUserId: actorId,
        action: 'staff.role_changed',
        targetType: 'staff_user',
        targetId: target.id,
        reason,
        ip,
        actionDetails: { before: { role: target.role }, after: { role } },
        createdAt: now,
      });
      await tx.update(staffUsers).set({ role, updatedAt: now }).where(eq(staffUsers.id, target.id));
      await tx
        .update(staffSessions)
        .set({ revokedAt: now })
        .where(and(eq(staffSessions.staffUserId, target.id), isNull(staffSessions.revokedAt)));
      await tx
        .update(staffChallenges)
        .set({ consumedAt: now })
        .where(
          and(
            eq(staffChallenges.staffUserId, target.id),
            ne(staffChallenges.purpose, 'enroll'),
            isNull(staffChallenges.consumedAt),
          ),
        );
    });
  }
}
