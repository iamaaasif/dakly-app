import { describe, expect, it } from 'vitest';

import type { Clock } from '../../platform/clock';
import type { StoreTransaction } from '../../platform/database/store-transaction';
import type { KnowledgeService } from '../knowledge/knowledge.service';
import { UnansweredQuestionsRepository } from './unanswered-questions.repository';
import { UnansweredQuestionsService } from './unanswered-questions.service';

const storeId = '0198c9d6-0000-7000-8000-000000000001';
const embedding = [0.1, 0.2];
const now = new Date('2026-11-30T01:00:00Z');

function build(open: { question: string } | null = { question: 'return nen?' }) {
  const recorded: unknown[] = [];
  const closed: unknown[] = [];
  const taught: unknown[] = [];
  const repository = {
    async record(_store: string, miss: unknown) {
      recorded.push(miss);
    },
    async findOpen() {
      return open;
    },
    async close(_store: string, id: string, change: unknown) {
      closed.push([id, change]);
    },
  } as unknown as UnansweredQuestionsRepository;
  const knowledge = {
    async create(_store: string, _actor: unknown, input: unknown) {
      taught.push(input);
      return { id: 'item-1' };
    },
  } as unknown as KnowledgeService;
  const transaction = { run: (_store: string, work: () => unknown) => work() } as StoreTransaction;
  const clock = { now: () => now } as Clock;
  const service = new UnansweredQuestionsService(repository, knowledge, transaction, clock);
  return { service, recorded, closed, taught };
}

describe('UnansweredQuestionsService', () => {
  it('never collects a question about price or stock', async () => {
    const { service, recorded } = build();
    await service.record(storeId, {
      question: 'এর দাম কত?',
      embedding,
      model: 'm',
      cause: 'no_match',
    });
    expect(recorded).toEqual([]);
  });

  it('collects any other question with the time it was asked', async () => {
    const { service, recorded } = build();
    await service.record(storeId, {
      question: 'return nen?',
      embedding,
      model: 'm',
      cause: 'no_match',
    });
    expect(recorded).toEqual([
      { question: 'return nen?', embedding, model: 'm', cause: 'no_match', now },
    ]);
  });

  it('teaches the owner answer under the customers question and closes it', async () => {
    const { service, closed, taught } = build();
    await service.answer(storeId, { kind: 'user', userId: 'u' }, 'q1', {
      answer: '৭ দিনের মধ্যে রিটার্ন',
    });
    expect(taught).toEqual([
      { kind: 'policy', question: 'return nen?', answer: '৭ দিনের মধ্যে রিটার্ন' },
    ]);
    expect(closed).toEqual([['q1', { status: 'answered', knowledgeItemId: 'item-1', now }]]);
  });

  it('refuses a question that is already answered', async () => {
    const { service } = build(null);
    await expect(
      service.answer(storeId, { kind: 'user', userId: 'u' }, 'q1', { answer: 'x' }),
    ).rejects.toMatchObject({ code: 'UNANSWERED_QUESTION_NOT_FOUND' });
    await expect(service.dismiss(storeId, 'q1')).rejects.toMatchObject({
      code: 'UNANSWERED_QUESTION_NOT_FOUND',
    });
  });
});
