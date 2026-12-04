import { Inject, Injectable } from '@nestjs/common';
import { and, desc, like, sql } from 'drizzle-orm';

import { platformSettings } from '@dakly/db/schema/admin';

import { TenantDatabase } from '../platform/database/tenant-database';

@Injectable()
export class AnnouncementsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  active(storeId: string, planId: string | null, now: Date) {
    return this.database.forStore(storeId, (tx) => {
      const timestamp = now.toISOString();
      const audience = sql`(${platformSettings.value}->'audience')`;
      const opens = sql`(${platformSettings.value}->>'startsAt')::timestamptz`;
      const closes = sql`(${platformSettings.value}->>'endsAt')::timestamptz`;

      return tx
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(
          and(
            like(platformSettings.key, 'announcement:%'),
            sql`${opens} <= ${timestamp}::timestamptz and ${closes} > ${timestamp}::timestamptz`,
            sql`(${platformSettings.value}->>'cancelledAt') is null`,
            sql`case ${audience}->>'kind'
              when 'all' then true
              when 'plan' then lower(${audience}->>'planId') = ${planId}
              when 'shops' then exists (
                select 1
                from jsonb_array_elements_text(${audience}->'storeIds') as shop(id)
                where lower(shop.id) = ${storeId}
              )
              else false end`,
          ),
        )
        .orderBy(desc(opens), desc(platformSettings.key));
    });
  }
}
