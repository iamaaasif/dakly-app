import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';

import type { StaffRosterQuery } from '@dakly/contracts/staff-roster';
import { staffPasskeys, staffSessions, staffUsers } from '@dakly/db/schema/admin';

import { StaffDatabase } from '../platform/database/staff-database';
import { STAFF_IDLE_MS } from './staff-session-policy';

@Injectable()
export class StaffRosterRepository {
  constructor(@Inject(StaffDatabase) private readonly database: StaffDatabase) {}

  list(actorId: string, { cursor, limit }: StaffRosterQuery, now: Date) {
    return this.database.forStaff(actorId, (tx) => {
      const currentSessions = and(
        eq(staffSessions.staffUserId, staffUsers.id),
        isNull(staffSessions.revokedAt),
        gt(staffSessions.expiresAt, now),
        gt(staffSessions.lastSeenAt, new Date(now.getTime() - STAFF_IDLE_MS)),
      );
      return tx
        .select({
          id: staffUsers.id,
          name: staffUsers.name,
          email: staffUsers.email,
          role: staffUsers.role,
          status: staffUsers.status,
          lastSignInAt: staffUsers.lastSignInAt,
          enrolled: sql<boolean>`(${staffUsers.enrolledAt} is not null and ${staffUsers.accessSubject} is not null)`,
          passkey: sql<boolean>`exists (
            select 1 from ${staffPasskeys} where ${staffPasskeys.staffUserId} = ${staffUsers.id}
          )`,
          totp: sql<boolean>`(${staffUsers.totpSecretCiphertext} is not null and ${staffUsers.totpKeyVersion} is not null)`,
          activeSessions: sql<number>`case when ${staffUsers.status} = 'active' then (
            select count(*)::int from ${staffSessions} where ${currentSessions}
          ) else 0 end`,
        })
        .from(staffUsers)
        .where(cursor ? gt(staffUsers.id, cursor) : undefined)
        .orderBy(staffUsers.id)
        .limit(limit + 1);
    });
  }
}
