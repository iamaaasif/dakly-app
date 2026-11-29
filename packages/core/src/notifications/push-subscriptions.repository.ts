import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';

import type { RegisterPushSubscriptionInput } from '@dakly/contracts/notifications';
import { pushSubscriptions } from '@dakly/db/schema/auth';
import { uuidv7 } from '@dakly/db/uuid-v7';

import { AccountDatabase } from '../platform/database/account-database';

@Injectable()
export class PushSubscriptionsRepository {
  constructor(@Inject(AccountDatabase) private readonly account: AccountDatabase) {}

  // A browser keeps one endpoint; when another member signs in on it the row moves to them.
  upsert(userId: string, input: RegisterPushSubscriptionInput): Promise<string> {
    return this.account.forUser(userId, async (tx) => {
      const [row] = await tx
        .insert(pushSubscriptions)
        .values({
          id: uuidv7(),
          userId,
          endpoint: input.endpoint,
          p256dh: input.keys.p256dh,
          auth: input.keys.auth,
          userAgent: input.userAgent ?? null,
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: {
            userId,
            p256dh: input.keys.p256dh,
            auth: input.keys.auth,
            userAgent: input.userAgent ?? null,
            createdAt: sql`now()`,
          },
        })
        .returning({ id: pushSubscriptions.id });
      return row!.id;
    });
  }

  async remove(userId: string, pushSubscriptionId: string): Promise<boolean> {
    const rows = await this.account.forUser(userId, (tx) =>
      tx
        .delete(pushSubscriptions)
        .where(
          and(eq(pushSubscriptions.id, pushSubscriptionId), eq(pushSubscriptions.userId, userId)),
        )
        .returning({ id: pushSubscriptions.id }),
    );
    return rows.length > 0;
  }
}
