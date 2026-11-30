import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import { OpenAiLlmDriver } from '@dakly/providers/llm/openai/openai-llm-driver';

import { OwnerIsolationFixture } from '../../../test/owner-isolation-fixture';
import { newId } from '../../platform/database/new-id';
import { TenantDatabase } from '../../platform/database/tenant-database';
import type { AiService } from '../ai.service';
import { KnowledgeSearchService } from '../knowledge-search.service';
import { KnowledgeIndexService } from './knowledge-index.service';
import {
  formatKnowledgeSearchScore,
  scoreKnowledgeSearch,
  type SearchOutcome,
} from './knowledge-search-eval';
import {
  evalAnswers,
  evalQuestions,
  evalShopGuide,
  evalWebsitePage,
} from './knowledge-search-eval-set';
import { KnowledgeRepository, type KnowledgeItem } from './knowledge.repository';
import type { WebPageFetcher } from './web-page/web-page-fetcher';

// The search_knowledge tool asks for this many passages.
const toolPassageLimit = 4;
const dimensions = 512;

// Runs the real indexer and the real hybrid search over the eval shop. In CI the vectors are
// spelling-based, so the numbers measure chunking and keyword search. With KNOWLEDGE_EVAL_LIVE=1
// and OPENAI_API_KEY set, the vectors come from the shop's embedding model.
describe('knowledge search eval', () => {
  const live = process.env.KNOWLEDGE_EVAL_LIVE === '1';
  const fixture = new OwnerIsolationFixture();
  const app = createDatabase(process.env.DATABASE_URL!);
  const repository = new KnowledgeRepository(new TenantDatabase(app.db));
  const ai = { embed: live ? liveEmbedding() : spellingEmbedding } as AiService;
  const now = new Date('2026-11-30T09:00:00Z');
  const guideBytes = Buffer.from(evalShopGuide.text);
  let outcomes: SearchOutcome[] = [];

  beforeAll(async () => {
    await fixture.setup();
    const storage = {
      async readBytes() {
        return { kind: 'found', bytes: guideBytes };
      },
    } as FileStorageDriver;
    const pages = {
      async fetch() {
        return { kind: 'page', finalUrl: evalWebsitePage.url, ...evalWebsitePage };
      },
    } as WebPageFetcher;
    const indexer = new KnowledgeIndexService(repository, storage, ai, pages);
    for (const item of await createShopKnowledge())
      await indexer.index(fixture.a, item.id, {
        revision: item.updatedAt.toISOString(),
        finalAttempt: true,
      });

    // Spelling vectors have no meaning for distance, so CI scores the ranking before the
    // relevance cut-off; live vectors score what the AI reads, cut-off included.
    const search = new KnowledgeSearchService(repository, ai, undefined as never);
    outcomes = [];
    for (const question of evalQuestions) {
      const hits = live
        ? await search.search(fixture.a, question.text, toolPassageLimit, false)
        : await rankedPassages(question.text);
      outcomes.push({ question, passages: hits.map(({ content }) => content) });
    }
  }, 300_000);

  afterAll(async () => {
    await app.pool.end();
    for (const table of ['knowledge_items', 'files'])
      await fixture.connection.pool.query(`delete from ${table} where store_id=$1`, [fixture.a]);
    await fixture.close();
  });

  it('finds the passage that answers a question at least as often as before', () => {
    const score = scoreKnowledgeSearch(outcomes);
    process.stdout.write(
      formatKnowledgeSearchScore(live ? 'live vectors' : 'spelling vectors', score),
    );

    // Measured on 2026-11-30 before any search change. Raise the floors when a change improves
    // search; never lower them to pass. Unanswerable questions get passages in CI; the cut-off is only scored with live vectors.
    expect(score.answerable).toBe(82);
    if (!live) {
      expect(score.found).toBeGreaterThanOrEqual(68);
      expect(score.meanReciprocalRank).toBeGreaterThanOrEqual(0.6);
    }
  });

  async function rankedPassages(query: string) {
    const {
      embeddings: [embedding],
      model,
    } = await ai.embed(fixture.a, [query]);
    return repository.search(fixture.a, {
      query,
      embedding: embedding!,
      model,
      limit: toolPassageLimit,
    });
  }

  async function createShopKnowledge(): Promise<KnowledgeItem[]> {
    const items: KnowledgeItem[] = [];
    for (const { question, answer, keywords } of evalAnswers)
      items.push(
        await repository.create(
          fixture.a,
          fixture.userA,
          { kind: 'policy', question, answer, keywords },
          now,
        ),
      );
    const fileId = newId();
    await repository.createFile(fixture.a, {
      id: fileId,
      contentType: 'text/plain',
      fileName: evalShopGuide.fileName,
      sizeBytes: guideBytes.length,
      objectKey: `stores/${fixture.a}/knowledge/${fileId}`,
      uploadedByUserId: fixture.userA,
      createdAt: now,
    });
    items.push(await repository.create(fixture.a, fixture.userA, { kind: 'file', fileId }, now));
    items.push(
      await repository.create(
        fixture.a,
        fixture.userA,
        { kind: 'url', url: evalWebsitePage.url },
        now,
      ),
    );
    return items;
  }
});

function liveEmbedding() {
  const driver = new OpenAiLlmDriver(process.env.OPENAI_API_KEY!);
  const model = process.env.AI_EMBEDDING_MODEL ?? 'text-embedding-3-large';
  return (_storeId: string, input: readonly string[]) =>
    driver.embed({ model, input, timeoutMs: 60_000 });
}

// Spelling pieces of three letters hashed into the vector, so texts that share spellings point
// the same way. It stands in for an embedding model without a network call.
async function spellingEmbedding(_storeId: string, input: readonly string[]) {
  return {
    model: 'spelling-vectors',
    embeddings: input.map(spellingVector),
    usage: { inputTokens: input.length, cachedInputTokens: 0, outputTokens: 0 },
  };
}

function spellingVector(text: string): number[] {
  const vector = Array.from({ length: dimensions }, () => 0);
  const words =
    text
      .normalize('NFC')
      .toLowerCase()
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  for (const word of words) {
    const letters = [...` ${word} `];
    for (let start = 0; start + 3 <= letters.length; start += 1) {
      const slot = hashPiece(letters.slice(start, start + 3).join('')) % dimensions;
      vector[slot] = (vector[slot] ?? 0) + 1;
    }
  }
  const length = Math.hypot(...vector) || 1;
  return vector.map((value) => value / length);
}

function hashPiece(piece: string): number {
  let hash = 2166136261;
  for (const letter of piece) {
    hash ^= letter.codePointAt(0)!;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}
