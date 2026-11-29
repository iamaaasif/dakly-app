import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import type { Database } from '@dakly/db/client';

import { DATABASE } from '../platform/database/database.tokens';

@Injectable()
export class StorePurgeRepository {
  constructor(@Inject(DATABASE) private readonly global: Database) {}

  async due(limit: number): Promise<string[]> {
    const { rows } = await this.global.execute<{ store_id: string }>(
      sql`select store_id from due_store_purges(${limit})`,
    );
    return rows.map((row) => row.store_id);
  }

  // The function checks again that the store is due, so a reopened store is never purged.
  async purge(storeId: string): Promise<void> {
    await this.global.execute(sql`select purge_closed_store(${storeId}::uuid)`);
  }
}
