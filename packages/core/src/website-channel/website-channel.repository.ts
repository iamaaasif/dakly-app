import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull, lt, ne, or, sql } from 'drizzle-orm';

import type { Database } from '@dakly/db/client';
import { channelConnections } from '@dakly/db/schema/channels';

import { DATABASE } from '../platform/database/database.tokens';
import { newId } from '../platform/database/new-id';
import { TenantDatabase } from '../platform/database/tenant-database';

const websiteFields = {
  id: channelConnections.id,
  isAiLive: channelConnections.isAiLive,
  settings: channelConnections.settings,
  widgetSeenAt: channelConnections.widgetSeenAt,
  createdAt: channelConnections.createdAt,
};

const isActiveWebsite = (storeId: string) =>
  and(
    eq(channelConnections.storeId, storeId),
    eq(channelConnections.kind, 'website'),
    ne(channelConnections.status, 'disconnected'),
  );

@Injectable()
export class WebsiteChannelRepository {
  constructor(
    @Inject(TenantDatabase) private readonly database: TenantDatabase,
    @Inject(DATABASE) private readonly globalDatabase: Database,
  ) {}

  async find(storeId: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx.select(websiteFields).from(channelConnections).where(isActiveWebsite(storeId)),
    );
    return row;
  }

  // The unique index allows one website chat per shop; a second insert returns undefined.
  async insert(
    storeId: string,
    input: { keyHash: string; settings: unknown; userId: string | null; now: Date },
  ) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(channelConnections)
        .values({
          id: newId(),
          storeId,
          kind: 'website',
          externalAccountId: input.keyHash,
          displayName: 'Website',
          settings: input.settings,
          connectedByUserId: input.userId,
          connectedAt: input.now,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoNothing()
        .returning(websiteFields),
    );
    return row;
  }

  async update(storeId: string, set: { settings: unknown; keyHash?: string }, now: Date) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(channelConnections)
        .set({
          settings: set.settings,
          // The new key is on no page yet, so the install check starts again.
          ...(set.keyHash && { externalAccountId: set.keyHash, widgetSeenAt: null }),
          updatedAt: now,
        })
        .where(isActiveWebsite(storeId))
        .returning(websiteFields),
    );
    return row;
  }

  // Public routes have no session. This function is the only way to go from a key to a store;
  // everything after it runs under that store's row level security.
  async findStoreIdByKeyHash(keyHash: string) {
    const result = await this.globalDatabase.execute<{ storeId: string | null }>(
      sql`select store_id_for_channel_account('website', ${keyHash}) as "storeId"`,
    );
    return result.rows[0]?.storeId ?? null;
  }

  // A busy site starts thousands of sessions; one write an hour is enough to show the code is live.
  async markWidgetSeen(storeId: string, id: string, now: Date, staleBefore: Date) {
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(channelConnections)
        .set({ widgetSeenAt: now })
        .where(
          and(
            isActiveWebsite(storeId),
            eq(channelConnections.id, id),
            or(
              isNull(channelConnections.widgetSeenAt),
              lt(channelConnections.widgetSeenAt, staleBefore),
            ),
          ),
        ),
    );
  }

  async findById(storeId: string, id: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(websiteFields)
        .from(channelConnections)
        .where(and(isActiveWebsite(storeId), eq(channelConnections.id, id))),
    );
    return row;
  }

  async findByKeyHash(storeId: string, keyHash: string) {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(websiteFields)
        .from(channelConnections)
        .where(and(isActiveWebsite(storeId), eq(channelConnections.externalAccountId, keyHash))),
    );
    return row;
  }
}
