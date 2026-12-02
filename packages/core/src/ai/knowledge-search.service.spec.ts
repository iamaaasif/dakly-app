import { describe, expect, it } from 'vitest';

import type { AiService } from './ai.service';
import type { KnowledgeHit, KnowledgeRepository } from './knowledge/knowledge.repository';
import { KnowledgeSearchService } from './knowledge-search.service';
import type { UnansweredQuestionsService } from './unanswered/unanswered-questions.service';

const storeId = 'dffb765b-69e5-46fc-8adc-886147a476ec';
const itemId = '8aa450d6-bf5b-4aef-945b-2777caff81e9';
const embedding = Array.from({ length: 512 }, () => 0.5);
const hit = (close: boolean): KnowledgeHit => ({
  itemId,
  content: 'ঢাকায় ডেলিভারি ৬০ টাকা।',
  fromWebsite: false,
  fromFile: false,
  close,
});

function build(hits: KnowledgeHit[], answering: number[] | 'failure' = [1]) {
  const misses: Parameters<UnansweredQuestionsService['record']>[] = [];
  const ai = {
    async run() {
      return answering === 'failure'
        ? { kind: 'failure', code: 'LLM_TIMEOUT' }
        : { kind: 'output', output: { answering } };
    },
    async embed() {
      return {
        embeddings: [embedding],
        model: 'test-model',
        usage: { inputTokens: 1, cachedInputTokens: 0, outputTokens: 0 },
      };
    },
  } as unknown as AiService;
  const repository = {
    async search(tenant: string, input: Parameters<KnowledgeRepository['search']>[1]) {
      return tenant === storeId && input.model === 'test-model' ? hits : [];
    },
  } as KnowledgeRepository;
  const unanswered = {
    async record(...args) {
      misses.push(args);
    },
  } as UnansweredQuestionsService;
  return { service: new KnowledgeSearchService(repository, ai, unanswered), misses };
}

describe('KnowledgeSearchService', () => {
  it('returns the hits of the store for the same query', async () => {
    const { service, misses } = build([hit(true)]);
    const { close, ...passage } = hit(true);
    expect(close).toBe(true);
    await expect(service.search(storeId, 'ঢাকা', 1, true)).resolves.toEqual([passage]);
    expect(misses).toEqual([]);
  });

  it('still gives the model a passage that is not close, so no answer is lost', async () => {
    const { service } = build([hit(false)]);
    const { close, ...passage } = hit(false);
    expect(close).toBe(false);
    await expect(service.search(storeId, 'ওয়ারেন্টি', 4, true)).resolves.toEqual([passage]);
  });

  it('keeps a chat question that found nothing', async () => {
    const { service, misses } = build([]);
    await service.search(storeId, 'return policy ki?', 4, true);
    expect(misses).toEqual([
      [
        storeId,
        { question: 'return policy ki?', embedding, model: 'test-model', cause: 'no_match' },
      ],
    ]);
  });

  it('keeps a chat question whose passages are all far away, as a weak match', async () => {
    const { service, misses } = build([hit(false)]);
    await service.search(storeId, 'ওয়ারেন্টি আছে?', 4, true);
    expect(misses[0]?.[1].cause).toBe('weak_match');
  });

  it('keeps nothing for a practice question', async () => {
    const { service, misses } = build([]);
    await service.search(storeId, 'return policy ki?', 4, false);
    expect(misses).toEqual([]);
  });

  it('drops a passage the judge says does not answer the question', async () => {
    const other = { ...hit(true), content: 'অফিস শুক্রবার বন্ধ।' };
    const { service } = build([other, hit(true)], [2]);
    const found = await service.search(storeId, 'ডেলিভারি চার্জ কত', 4, false);
    expect(found.map(({ content }) => content)).toEqual([hit(true).content]);
  });

  it('returns nothing and keeps a chat question when no passage answers it', async () => {
    const { service, misses } = build([hit(true)], []);
    await expect(service.search(storeId, 'bike delivery hobe?', 4, true)).resolves.toEqual([]);
    expect(misses[0]?.[1].cause).toBe('weak_match');
  });

  it('keeps every passage when the judge is unavailable', async () => {
    const { service } = build([hit(true)], 'failure');
    await expect(service.search(storeId, 'ঢাকা', 4, false)).resolves.toHaveLength(1);
  });
});
