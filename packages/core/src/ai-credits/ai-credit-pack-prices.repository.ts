import { Inject, Injectable } from '@nestjs/common';
import { eq, inArray, sql } from 'drizzle-orm';

import type { UpdateAiCreditPackPriceInput } from '@dakly/contracts/admin-pricing';
import type { Database } from '@dakly/db/client';
import { platformSettings, staffAuditLog } from '@dakly/db/schema/admin';

import { DATABASE } from '../platform/database/database.tokens';
import { StaffDatabase } from '../platform/database/staff-database';

const packPricePrefix = 'ai_credit_pack_price:';
const settingKey = (packId: string) => `${packPricePrefix}${packId}`;

@Injectable()
export class AiCreditPackPricesRepository {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(StaffDatabase) private readonly staff: StaffDatabase,
  ) {}

  async read(packIds: readonly string[]): Promise<Map<string, unknown>> {
    const rows = await this.database
      .select({ key: platformSettings.key, value: platformSettings.value })
      .from(platformSettings)
      .where(inArray(platformSettings.key, packIds.map(settingKey)));
    return new Map(rows.map(({ key, value }) => [key.slice(packPricePrefix.length), value]));
  }

  change(input: {
    auditId: string;
    staffUserId: string;
    packId: string;
    change: UpdateAiCreditPackPriceInput;
    ip: string;
    defaultPricePoisha: number;
  }): Promise<void> {
    const key = settingKey(input.packId);
    const { pricePoisha, reason } = input.change;
    return this.staff.forStaff(input.staffUserId, async (tx) => {
      // A pack's first edit has no row to lock. Serialise edits so each audit sees its predecessor.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
      const [previous] = await tx
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(eq(platformSettings.key, key));
      await tx.insert(staffAuditLog).values({
        id: input.auditId,
        staffUserId: input.staffUserId,
        action: 'ai_credit_pack.price_changed',
        targetType: 'platform_setting',
        targetId: input.auditId,
        actionDetails: {
          packId: input.packId,
          previousPricePoisha: previous ? previous.value : input.defaultPricePoisha,
          pricePoisha,
        },
        reason,
        ip: input.ip,
      });
      const setting = { value: pricePoisha, updatedByStaffId: input.staffUserId };
      await tx
        .insert(platformSettings)
        .values({ key, ...setting })
        .onConflictDoUpdate({
          target: platformSettings.key,
          set: { ...setting, updatedAt: new Date() },
        });
    });
  }
}
