import { Inject, Injectable } from '@nestjs/common';
import { and, asc, count, eq, gt, ilike, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';

import type { SegmentListQuery, SegmentRules } from '@dakly/contracts/segments';
import { bdAreas } from '@dakly/db/schema/areas';
import { segments } from '@dakly/db/schema/contacts';

import { isConstraintViolation } from '../platform/database/error-code';
import { escapeLike } from '../platform/database/escape-like';
import { TenantDatabase } from '../platform/database/tenant-database';

export type Segment = {
  id: string;
  name: string;
  rules: SegmentRules;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

const segmentColumns = {
  id: segments.id,
  name: segments.name,
  rules: segments.rules,
  archivedAt: segments.archivedAt,
  createdAt: segments.createdAt,
  updatedAt: segments.updatedAt,
};

@Injectable()
export class SegmentsRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  // The courier area list is shared by every store, so this reads no shop data.
  districtNames(storeId: string) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({ name: bdAreas.name, nameBn: bdAreas.nameBn })
        .from(bdAreas)
        .where(eq(bdAreas.kind, 'district'))
        .orderBy(asc(bdAreas.name)),
    );
  }

  list(storeId: string, query: SegmentListQuery): Promise<Segment[]> {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(segmentColumns)
        .from(segments)
        .where(
          and(
            eq(segments.storeId, storeId),
            query.include
              ? or(eq(segments.oneOff, false), inArray(segments.id, query.include))
              : eq(segments.oneOff, false),
            query.status === 'active' ? isNull(segments.archivedAt) : undefined,
            query.status === 'archived' ? isNotNull(segments.archivedAt) : undefined,
            query.search ? ilike(segments.name, `%${escapeLike(query.search)}%`) : undefined,
            query.cursor ? gt(segments.id, query.cursor) : undefined,
          ),
        )
        .orderBy(asc(segments.id))
        .limit(query.limit + 1),
    );
  }

  async find(storeId: string, id: string): Promise<Segment | undefined> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(segmentColumns)
        .from(segments)
        .where(and(eq(segments.storeId, storeId), eq(segments.id, id)))
        .limit(1),
    );
    return row;
  }

  async countByStatus(storeId: string): Promise<{ active: number; archived: number }> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          active: count(sql`1`)
            .mapWith(Number)
            .as('active'),
          archived: count(segments.archivedAt),
        })
        .from(segments)
        .where(and(eq(segments.storeId, storeId), eq(segments.oneOff, false))),
    );
    return { active: row!.active - row!.archived, archived: row!.archived };
  }

  // Idempotent: an already archived segment keeps its first archive time.
  async setArchived(
    storeId: string,
    id: string,
    archivedAt: Date | null,
  ): Promise<Segment | undefined> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(segments)
        .set({ archivedAt })
        .where(
          and(
            eq(segments.storeId, storeId),
            eq(segments.id, id),
            archivedAt ? isNull(segments.archivedAt) : isNotNull(segments.archivedAt),
          ),
        )
        .returning(segmentColumns),
    );
    return row ?? this.find(storeId, id);
  }

  async findArchivedIds(storeId: string, ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: segments.id })
        .from(segments)
        .where(
          and(
            eq(segments.storeId, storeId),
            inArray(segments.id, ids),
            isNotNull(segments.archivedAt),
          ),
        ),
    );
    return rows.map((row) => row.id);
  }

  async countSaved(storeId: string): Promise<number> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ count: count() })
        .from(segments)
        .where(and(eq(segments.storeId, storeId), eq(segments.oneOff, false))),
    );
    return row!.count;
  }

  async insert(
    storeId: string,
    segment: Pick<Segment, 'name' | 'rules'> & { createdByUserId: string | null; oneOff?: boolean },
  ): Promise<Segment | 'name_taken'> {
    try {
      const [row] = await this.database.forStore(storeId, (tx) =>
        tx
          .insert(segments)
          .values({ storeId, ...segment })
          .returning(segmentColumns),
      );
      return row!;
    } catch (error) {
      if (isConstraintViolation(error, '23505', 'segments_store_id_name_key')) return 'name_taken';
      throw error;
    }
  }

  // A name another segment has is refused by the unique index, so saves need no name lock. The
  // caller's transaction is then aborted and must roll back.
  async change(
    storeId: string,
    id: string,
    change: Partial<Pick<Segment, 'name' | 'rules'>> & Pick<Segment, 'updatedAt'>,
  ): Promise<Segment | 'name_taken' | undefined> {
    try {
      const [row] = await this.database.forStore(storeId, (tx) =>
        tx
          .update(segments)
          .set(change)
          .where(and(eq(segments.storeId, storeId), eq(segments.id, id)))
          .returning(segmentColumns),
      );
      return row;
    } catch (error) {
      if (isConstraintViolation(error, '23505', 'segments_store_id_name_key')) return 'name_taken';
      throw error;
    }
  }

  async remove(storeId: string, id: string): Promise<boolean> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .delete(segments)
        .where(and(eq(segments.storeId, storeId), eq(segments.id, id)))
        .returning({ id: segments.id }),
    );
    return rows.length > 0;
  }
}
