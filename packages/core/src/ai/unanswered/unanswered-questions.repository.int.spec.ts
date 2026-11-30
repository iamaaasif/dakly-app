import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';

import { OwnerIsolationFixture } from '../../../test/owner-isolation-fixture';
import { TenantDatabase } from '../../platform/database/tenant-database';
import { KnowledgeRepository } from '../knowledge/knowledge.repository';
import { UnansweredQuestionsRepository } from './unanswered-questions.repository';

const direction = (angle: number) => {
  const vector = Array.from({ length: 512 }, () => 0);
  vector[0] = Math.cos(angle);
  vector[1] = Math.sin(angle);
  return vector;
};
const now = new Date('2026-11-30T01:00:00Z');
const miss = (question: string, angle: number) => ({
  question,
  embedding: direction(angle),
  model: 'test-model',
  cause: 'no_match' as const,
  now,
});

describe('UnansweredQuestionsRepository', () => {
  const fixture = new OwnerIsolationFixture();
  const app = createDatabase(process.env.DATABASE_URL!);
  const repository = new UnansweredQuestionsRepository(new TenantDatabase(app.db));

  beforeAll(async () => fixture.setup());
  afterAll(async () => {
    await app.pool.end();
    await fixture.connection.pool.query(
      'delete from ai_unanswered_questions where store_id=any($1::uuid[])',
      [[fixture.a, fixture.b]],
    );
    await fixture.connection.pool.query(
      'delete from knowledge_items where store_id=any($1::uuid[])',
      [[fixture.a, fixture.b]],
    );
    await fixture.close();
  });

  it('counts a close question under the first one and keeps a far one apart', async () => {
    await repository.record(fixture.a, miss('return nen?', 0));
    await repository.record(fixture.a, miss('রিটার্ন করা যায়?', 0.1));
    await repository.record(fixture.a, miss('warranty ache?', 1.5));

    const rows = await repository.listOpen(fixture.a);
    expect(rows.map(({ question, timesAsked }) => [question, timesAsked])).toEqual([
      ['return nen?', 2],
      ['warranty ache?', 1],
    ]);
  });

  it('never groups or lists across stores', async () => {
    await repository.record(fixture.b, miss('return nen?', 0));

    expect(await repository.listOpen(fixture.b)).toHaveLength(1);
    const [first] = await repository.listOpen(fixture.a);
    expect(await repository.findOpen(fixture.b, first!.id)).toBeNull();
  });

  it('starts a new group once the old one is answered', async () => {
    const [first] = await repository.listOpen(fixture.a);
    await repository.close(fixture.a, first!.id, {
      status: 'answered',
      knowledgeItemId: null,
      now,
    });
    await repository.record(fixture.a, miss('return nen?', 0));

    const rows = await repository.listOpen(fixture.a);
    expect(rows.find((row) => row.id === first!.id)).toBeUndefined();
    expect(rows.map((row) => row.timesAsked).sort()).toEqual([1, 1]);
  });

  it('lets the owner delete an answer that was written for a question', async () => {
    const database = new TenantDatabase(app.db);
    const knowledge = new KnowledgeRepository(database);
    const item = await knowledge.create(
      fixture.a,
      fixture.userA,
      { kind: 'policy', question: 'return nen?', answer: '৭ দিনের মধ্যে।' },
      now,
    );
    await repository.record(fixture.a, miss('refund koto din?', 3));
    const row = (await repository.listOpen(fixture.a)).find(
      (q) => q.question === 'refund koto din?',
    );
    await repository.close(fixture.a, row!.id, {
      status: 'answered',
      knowledgeItemId: item.id,
      now,
    });

    await expect(knowledge.remove(fixture.a, item.id)).resolves.toBe(true);
    const { rows } = await fixture.connection.pool.query(
      'select knowledge_item_id from ai_unanswered_questions where id = $1',
      [row!.id],
    );
    expect(rows).toEqual([{ knowledge_item_id: null }]);
  });
});
