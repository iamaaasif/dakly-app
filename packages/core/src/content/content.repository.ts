import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';

import type {
  BrandProfile,
  ContentPieceListQuery,
  UpdateContentPieceInput,
} from '@dakly/contracts/content';
import type { WeeklyPlan } from '@dakly/contracts/content-writing';
import { brandProfiles, contentPieces, contentWeeklyPlans } from '@dakly/db/schema/social';

import { TenantDatabase } from '../platform/database/tenant-database';

const profileFields = {
  voice: brandProfiles.voice,
  audience: brandProfiles.audience,
  languages: brandProfiles.languages,
  hashtags: brandProfiles.hashtags,
  preferredWords: brandProfiles.preferredWords,
  wordsToAvoid: brandProfiles.wordsToAvoid,
  callToActionBn: brandProfiles.callToActionBn,
  callToActionEn: brandProfiles.callToActionEn,
};

const pieceFields = {
  id: contentPieces.id,
  kind: contentPieces.kind,
  language: contentPieces.language,
  body: contentPieces.body,
  createdByUserId: contentPieces.createdByUserId,
  isAiWritten: contentPieces.isAiWritten,
  aiRunId: contentPieces.aiRunId,
  createdAt: contentPieces.createdAt,
  updatedAt: contentPieces.updatedAt,
};

const planFields = {
  id: contentWeeklyPlans.id,
  aiRunId: contentWeeklyPlans.aiRunId,
  items: contentWeeklyPlans.items,
  approvedAt: contentWeeklyPlans.approvedAt,
};

@Injectable()
export class ContentRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async saveWeeklyPlan(
    storeId: string,
    userId: string,
    plan: Pick<WeeklyPlan, 'aiRunId' | 'items'>,
  ) {
    const [saved] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(contentWeeklyPlans)
        .values({ storeId, createdByUserId: userId, ...plan })
        .returning(planFields),
    );
    return saved;
  }

  async approveWeeklyPlan(storeId: string, userId: string, planId: string, now: Date) {
    const [approved] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(contentWeeklyPlans)
        .set({
          approvedAt: sql`coalesce(${contentWeeklyPlans.approvedAt}, ${now.toISOString()}::timestamptz)`,
        })
        .where(
          and(
            eq(contentWeeklyPlans.storeId, storeId),
            eq(contentWeeklyPlans.createdByUserId, userId),
            eq(contentWeeklyPlans.id, planId),
          ),
        )
        .returning(planFields),
    );
    return approved;
  }

  async latestSharedPlan(storeId: string) {
    const [approved] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(planFields)
        .from(contentWeeklyPlans)
        .where(
          and(eq(contentWeeklyPlans.storeId, storeId), isNotNull(contentWeeklyPlans.approvedAt)),
        )
        .orderBy(desc(contentWeeklyPlans.approvedAt), desc(contentWeeklyPlans.id))
        .limit(1),
    );
    return approved;
  }

  async findBrandProfile(storeId: string) {
    const [profile] = await this.database.forStore(storeId, (tx) =>
      tx.select(profileFields).from(brandProfiles).where(eq(brandProfiles.storeId, storeId)),
    );
    return profile;
  }

  async saveBrandProfile(storeId: string, input: BrandProfile, userId: string, now: Date) {
    const values = { ...input, updatedByUserId: userId, updatedAt: now };
    const [profile] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(brandProfiles)
        .values({ storeId, ...values })
        .onConflictDoUpdate({ target: brandProfiles.storeId, set: values })
        .returning(profileFields),
    );
    return profile!;
  }

  listPieces(storeId: string, { kind, language, cursor, limit }: ContentPieceListQuery) {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select({
          ...pieceFields,
          cursorTime: sql<string>`to_char(${contentPieces.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
        })
        .from(contentPieces)
        .where(
          and(
            eq(contentPieces.storeId, storeId),
            kind && eq(contentPieces.kind, kind),
            language && eq(contentPieces.language, language),
            cursor
              ? sql`(${contentPieces.createdAt}, ${contentPieces.id}) <
                (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`
              : undefined,
          ),
        )
        .orderBy(desc(contentPieces.createdAt), desc(contentPieces.id))
        .limit(limit + 1),
    );
  }

  async findPiece(storeId: string, id: string) {
    const [piece] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(pieceFields)
        .from(contentPieces)
        .where(and(eq(contentPieces.storeId, storeId), eq(contentPieces.id, id))),
    );
    return piece;
  }

  async createPiece(
    storeId: string,
    input: Pick<
      typeof contentPieces.$inferInsert,
      'kind' | 'language' | 'body' | 'isAiWritten' | 'aiRunId'
    >,
    userId: string,
    now: Date,
  ) {
    const [piece] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(contentPieces)
        .values({ ...input, storeId, createdByUserId: userId, createdAt: now, updatedAt: now })
        .returning(pieceFields),
    );
    return piece!;
  }

  async updatePiece(
    storeId: string,
    id: string,
    { kind, language, body }: UpdateContentPieceInput,
    now: Date,
  ) {
    const [piece] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(contentPieces)
        .set({ kind, language, body, updatedAt: now })
        .where(and(eq(contentPieces.storeId, storeId), eq(contentPieces.id, id)))
        .returning(pieceFields),
    );
    return piece;
  }

  async deletePiece(storeId: string, id: string) {
    const [piece] = await this.database.forStore(storeId, (tx) =>
      tx
        .delete(contentPieces)
        .where(and(eq(contentPieces.storeId, storeId), eq(contentPieces.id, id)))
        .returning({ id: contentPieces.id }),
    );
    return Boolean(piece);
  }
}
