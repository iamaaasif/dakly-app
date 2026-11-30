import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, sql } from 'drizzle-orm';

import type {
  ChangeKnowledgeItemInput,
  CreateKnowledgeItemInput,
  ListKnowledgeItemsQuery,
} from '@dakly/contracts/knowledge';
import { knowledgeChunks, knowledgeItems } from '@dakly/db/schema/ai';
import { files } from '@dakly/db/schema/platform';

import { TenantDatabase } from '../../platform/database/tenant-database';

const columns = {
  id: knowledgeItems.id,
  kind: knowledgeItems.kind,
  title: knowledgeItems.title,
  question: knowledgeItems.question,
  answer: knowledgeItems.answer,
  keywords: knowledgeItems.keywords,
  fileId: knowledgeItems.fileId,
  sourceUrl: knowledgeItems.sourceUrl,
  status: knowledgeItems.status,
  factsCount: knowledgeItems.factsCount,
  timesUsed: knowledgeItems.timesUsed,
  createdAt: knowledgeItems.createdAt,
  updatedAt: knowledgeItems.updatedAt,
};

// Reads add the file's name; an insert or update cannot join, so the service supplies it.
const listColumns = {
  ...columns,
  fileName: files.fileName,
  fileRejectReason: files.rejectReason,
};

export type KnowledgeItem = Pick<typeof knowledgeItems.$inferSelect, keyof typeof columns>;
export type KnowledgeListItem = KnowledgeItem & {
  fileName: string | null;
  fileRejectReason: string | null;
};
export type KnowledgeChunk = Pick<
  typeof knowledgeChunks.$inferInsert,
  'content' | 'embedding' | 'embeddingModel' | 'tokenCount'
>;

// Text from a shop's website is general information; it never decides a price, discount or stock.
export type KnowledgeHit = {
  itemId: string;
  content: string;
  fromWebsite: boolean;
  fromFile: boolean;
  // False when the passage is too far from the question to be trusted as an answer.
  related: boolean;
};

// Cosine distance past which a passage no longer answers the question; tuned with the eval set.
// Only the distance counts: one shared common word in the keyword match proves nothing.
export const RELATED_DISTANCE = 0.65;
// A passage farther than that still counts when it sits within this margin of the closest passage
// and under the ceiling, so a question whose best match is only fairly close keeps that match.
export const RELATED_MARGIN = 0.05;
export const RELATED_CEILING = 0.8;

@Injectable()
export class KnowledgeRepository {
  constructor(@Inject(TenantDatabase) private readonly database: TenantDatabase) {}

  async hasActive(storeId: string): Promise<boolean> {
    const rows = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ id: knowledgeItems.id })
        .from(knowledgeItems)
        .where(and(eq(knowledgeItems.storeId, storeId), eq(knowledgeItems.status, 'active')))
        .limit(1),
    );
    return rows.length > 0;
  }

  async create(
    storeId: string,
    userId: string,
    input: CreateKnowledgeItemInput,
    now: Date,
  ): Promise<KnowledgeItem> {
    const [item] = await this.database.forStore(storeId, (tx) =>
      tx
        .insert(knowledgeItems)
        .values({
          ...(input.kind === 'url' ? { kind: input.kind, sourceUrl: input.url } : input),
          storeId,
          status: 'processing',
          createdByUserId: userId,
          createdAt: now,
          updatedAt: now,
        })
        .returning(columns),
    );
    return item!;
  }

  async count(storeId: string): Promise<number> {
    const [row] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({ total: sql<number>`count(*)::int` })
        .from(knowledgeItems)
        .where(eq(knowledgeItems.storeId, storeId)),
    );
    return row?.total ?? 0;
  }

  async createAnswers(
    storeId: string,
    userId: string,
    answers: { title?: string; question: string; answer: string; keywords: string[] }[],
    now: Date,
  ): Promise<KnowledgeItem[]> {
    return this.database.forStore(storeId, (tx) =>
      tx
        .insert(knowledgeItems)
        .values(
          answers.map((answer) => ({
            ...answer,
            kind: 'policy' as const,
            storeId,
            status: 'processing' as const,
            createdByUserId: userId,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .returning(columns),
    );
  }

  list(storeId: string, query: ListKnowledgeItemsQuery): Promise<KnowledgeListItem[]> {
    return this.database.forStore(storeId, (tx) =>
      tx
        .select(listColumns)
        .from(knowledgeItems)
        .leftJoin(
          files,
          and(eq(files.storeId, knowledgeItems.storeId), eq(files.id, knowledgeItems.fileId)),
        )
        .where(
          and(
            eq(knowledgeItems.storeId, storeId),
            query.cursor ? gt(knowledgeItems.id, query.cursor) : undefined,
          ),
        )
        .orderBy(asc(knowledgeItems.id))
        .limit(query.limit + 1),
    );
  }

  async find(storeId: string, itemId: string): Promise<KnowledgeListItem | undefined> {
    const [item] = await this.database.forStore(storeId, (tx) =>
      tx
        .select(listColumns)
        .from(knowledgeItems)
        .leftJoin(
          files,
          and(eq(files.storeId, knowledgeItems.storeId), eq(files.id, knowledgeItems.fileId)),
        )
        .where(and(eq(knowledgeItems.storeId, storeId), eq(knowledgeItems.id, itemId))),
    );
    return item;
  }

  async change(
    storeId: string,
    itemId: string,
    input: ChangeKnowledgeItemInput,
    now: Date,
  ): Promise<KnowledgeItem | undefined> {
    const [item] = await this.database.forStore(storeId, (tx) =>
      tx
        .update(knowledgeItems)
        .set({
          ...input,
          factsCount: 0,
          status: 'processing',
          // Index writes compare this revision after returning from the model.
          updatedAt: sql`greatest(${knowledgeItems.updatedAt} + interval '1 millisecond', ${now.toISOString()}::timestamptz)`,
        })
        .where(
          and(
            eq(knowledgeItems.storeId, storeId),
            eq(knowledgeItems.id, itemId),
            eq(knowledgeItems.kind, 'fileId' in input ? 'file' : 'policy'),
          ),
        )
        .returning(columns),
    );
    return item;
  }

  // Counts one use per lookup in a real chat. The revision column stays
  // as it is because index writes compare it.
  async recordUse(storeId: string, itemIds: string[]): Promise<void> {
    if (!itemIds.length) return;
    await this.database.forStore(storeId, (tx) =>
      tx
        .update(knowledgeItems)
        .set({
          timesUsed: sql`${knowledgeItems.timesUsed} + 1`,
          updatedAt: knowledgeItems.updatedAt,
        })
        .where(and(eq(knowledgeItems.storeId, storeId), inArray(knowledgeItems.id, itemIds))),
    );
  }

  async remove(storeId: string, itemId: string): Promise<boolean> {
    const removed = await this.database.forStore(storeId, (tx) =>
      tx
        .delete(knowledgeItems)
        .where(and(eq(knowledgeItems.storeId, storeId), eq(knowledgeItems.id, itemId)))
        .returning({ id: knowledgeItems.id }),
    );
    return removed.length > 0;
  }

  async finishIndex(
    storeId: string,
    itemId: string,
    revision: Date,
    {
      chunks,
      file,
    }: {
      chunks: readonly KnowledgeChunk[];
      file?: { rejection: string | null; sha256?: Buffer } | { sha256: Buffer };
    },
  ): Promise<boolean> {
    return this.database.forStore(storeId, async (tx) => {
      const [item] = await tx
        .update(knowledgeItems)
        .set({
          status: chunks.length ? 'active' : 'failed',
          factsCount: chunks.length,
          updatedAt: knowledgeItems.updatedAt,
        })
        .where(
          and(
            eq(knowledgeItems.storeId, storeId),
            eq(knowledgeItems.id, itemId),
            eq(knowledgeItems.updatedAt, revision),
            eq(knowledgeItems.status, 'processing'),
          ),
        )
        .returning({ fileId: knowledgeItems.fileId });
      if (!item) return false;
      await tx
        .delete(knowledgeChunks)
        .where(
          and(eq(knowledgeChunks.storeId, storeId), eq(knowledgeChunks.knowledgeItemId, itemId)),
        );
      if (chunks.length)
        await tx
          .insert(knowledgeChunks)
          .values(chunks.map((chunk) => ({ ...chunk, storeId, knowledgeItemId: itemId })));
      if (item.fileId && file)
        await tx
          .update(files)
          .set({
            ...('rejection' in file
              ? { status: file.rejection ? 'rejected' : 'ready', rejectReason: file.rejection }
              : {}),
            sha256: file.sha256,
          })
          .where(
            and(
              eq(files.id, item.fileId),
              eq(files.storeId, storeId),
              eq(files.purpose, 'knowledge_file'),
            ),
          );
      return true;
    });
  }

  async createFile(
    storeId: string,
    file: Pick<
      typeof files.$inferInsert,
      | 'id'
      | 'objectKey'
      | 'fileName'
      | 'contentType'
      | 'sizeBytes'
      | 'uploadedByUserId'
      | 'createdAt'
    >,
  ): Promise<void> {
    await this.database.forStore(storeId, (tx) =>
      tx.insert(files).values({ ...file, storeId, purpose: 'knowledge_file' }),
    );
  }

  async search(
    storeId: string,
    input: { query: string; embedding: readonly number[]; model: string; limit: number },
  ): Promise<KnowledgeHit[]> {
    const { query, embedding, model, limit } = input;
    const vector = JSON.stringify(embedding);
    const result = await this.database.forStore(storeId, (tx) =>
      tx.execute<KnowledgeHit>(sql`
        WITH eligible AS (
          SELECT chunk.id, chunk.knowledge_item_id, chunk.content, item.kind = 'url' AS from_website,
            item.kind = 'file' AS from_file,
            chunk.embedding <=> ${vector}::vector AS distance,
            to_tsvector('simple', normalize(chunk.content) || ' ' || chunk.search_keys) AS document
          FROM knowledge_chunks chunk
          JOIN knowledge_items item
            ON item.store_id = chunk.store_id AND item.id = chunk.knowledge_item_id
          LEFT JOIN files file ON file.store_id = item.store_id AND file.id = item.file_id
          WHERE chunk.store_id = ${storeId} AND item.status = 'active'
            AND file.status IS DISTINCT FROM 'rejected'
            AND chunk.embedding_model = ${model}
        ),
        terms AS (
          SELECT replace(
            plainto_tsquery('simple', normalize(${query}::text) || ' ' || knowledge_search_keys(${query}::text))::text,
            '&', '|')::tsquery AS text
        ),
        ranks AS (
          SELECT id, row_number() OVER (ORDER BY distance, id) AS rank FROM eligible
          UNION ALL
          SELECT id, row_number() OVER (ORDER BY ts_rank_cd(document, terms.text, 32) DESC, id)
          FROM eligible CROSS JOIN terms WHERE document @@ terms.text
        ),
        scores AS (
          SELECT id, sum(1.0 / (60 + rank)) AS score FROM ranks GROUP BY id
        )
        SELECT eligible.knowledge_item_id AS "itemId", eligible.content,
          eligible.from_website AS "fromWebsite", eligible.from_file AS "fromFile",
          (eligible.distance <= ${RELATED_DISTANCE}
            OR (eligible.distance <= ${RELATED_CEILING}
              AND eligible.distance <= min(eligible.distance) OVER () + ${RELATED_MARGIN})) AS related
        FROM scores JOIN eligible USING (id)
        ORDER BY scores.score DESC, eligible.id
        LIMIT ${limit}
      `),
    );
    return result.rows;
  }

  async findFile(storeId: string, fileId: string) {
    const [file] = await this.database.forStore(storeId, (tx) =>
      tx
        .select({
          status: files.status,
          fileName: files.fileName,
          objectKey: files.objectKey,
          contentType: files.contentType,
          sizeBytes: files.sizeBytes,
        })
        .from(files)
        .where(
          and(
            eq(files.storeId, storeId),
            eq(files.id, fileId),
            eq(files.purpose, 'knowledge_file'),
          ),
        ),
    );
    return file;
  }
}
