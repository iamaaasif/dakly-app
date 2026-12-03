import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import type { FileStorageDriver } from '@dakly/providers/file-storage/file-storage-driver';
import { OpenAiLlmDriver } from '@dakly/providers/llm/openai/openai-llm-driver';
import { FakeMalwareScanDriver } from '@dakly/providers/malware-scan/fake-malware-scan-driver';

import { OwnerIsolationFixture } from '../../../test/owner-isolation-fixture';
import { newId } from '../../platform/database/new-id';
import { StoreTransaction } from '../../platform/database/store-transaction';
import { TenantDatabase } from '../../platform/database/tenant-database';
import { UploadSafetyService } from '../../platform/file-storage/upload-safety.service';
import { OutboxRepository } from '../../platform/outbox/outbox.repository';
import { OutboxService } from '../../platform/outbox/outbox.service';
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

const safeUploads = new UploadSafetyService(new FakeMalwareScanDriver());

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
  const tenant = new TenantDatabase(app.db);
  const repository = new KnowledgeRepository(tenant);
  const transaction = new StoreTransaction(tenant);
  const outbox = new OutboxService(new OutboxRepository(app.db, tenant), transaction);
  const judge = live ? liveJudge() : undefined;
  const ai = {
    embed: live ? liveEmbedding() : spellingEmbedding,
    run: judge?.run ?? (async () => ({ kind: 'failure', code: 'AI_PAUSED' })),
  } as AiService;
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
    const indexer = new KnowledgeIndexService(
      repository,
      storage,
      ai,
      pages,
      safeUploads,
      transaction,
      outbox,
      { now: () => now },
    );
    for (const item of await createShopKnowledge())
      await indexer.index(fixture.a, item.id, {
        revision: item.updatedAt.toISOString(),
        finalAttempt: true,
      });

    const search = new KnowledgeSearchService(repository, ai, undefined as never);
    outcomes = [];
    for (const question of evalQuestions) {
      const hits = await search.search(fixture.a, question.text, toolPassageLimit, false);
      outcomes.push({ question, passages: hits.map(({ content }) => content) });
    }
    if (judge) process.stdout.write(judge.report(evalQuestions.length));
  }, 300_000);

  afterAll(async () => {
    await app.pool.end();
    for (const table of ['knowledge_items', 'files', 'outbox_events'])
      await fixture.connection.pool.query(`delete from ${table} where store_id=$1`, [fixture.a]);
    await fixture.close();
  });

  it('finds the passage that answers a question at least as often as before', () => {
    const score = scoreKnowledgeSearch(outcomes);
    process.stdout.write(
      formatKnowledgeSearchScore(live ? 'live vectors' : 'spelling vectors', score),
    );

    // Measured on 2026-11-30 before any search change. Raise the floors when a change improves
    // search; never lower them to pass. The relevance judge runs only live; without it every
    // passage is kept, so the numbers below are the ones before AI-46.
    expect(score.answerable).toBe(82);
    if (live) {
      expect(score.found).toBeGreaterThanOrEqual(81);
      expect(score.meanReciprocalRank).toBeGreaterThanOrEqual(0.83);
      expect(score.returnedNothing).toBeGreaterThan(0);
    } else {
      expect(score.found).toBeGreaterThanOrEqual(68);
      expect(score.meanReciprocalRank).toBeGreaterThanOrEqual(0.6);
    }
  });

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

// The relevance judge on the shop's fast model, with the time and tokens it uses per question.
function liveJudge() {
  const driver = new OpenAiLlmDriver(process.env.OPENAI_API_KEY!);
  const model = process.env.AI_FAST_MODEL!;
  const durations: number[] = [];
  let inputTokens = 0;
  let outputTokens = 0;
  return {
    async run(_storeId: string, request: Parameters<AiService['run']>[1]) {
      const started = Date.now();
      try {
        const result = await driver.respond({
          model,
          instructions: request.prompt.instructions,
          input: request.input,
          output: request.output,
          timeoutMs: 60_000,
        });
        durations.push(Date.now() - started);
        inputTokens += result.usage.inputTokens;
        outputTokens += result.usage.outputTokens;
        if (result.kind !== 'output') return { kind: 'failure', code: 'LLM_INVALID_RESPONSE' };
        return { kind: 'output', output: request.output.parse(result.output) };
      } catch {
        return { kind: 'failure', code: 'LLM_REQUEST_FAILED' };
      }
    },
    report(questions: number) {
      const sorted = [...durations].sort((a, b) => a - b);
      const at = (share: number) => sorted[Math.floor(share * (sorted.length - 1))] ?? 0;
      return [
        `Relevance judge (${model}): ${durations.length}/${questions} calls`,
        `  latency p50 ${at(0.5)} ms, p95 ${at(0.95)} ms`,
        `  tokens per call: ${Math.round(inputTokens / (durations.length || 1))} in, ${Math.round(outputTokens / (durations.length || 1))} out`,
        '',
      ].join('\n');
    },
  };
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
