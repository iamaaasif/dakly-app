import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createDatabase } from '@dakly/db/client';
import { aiRuns } from '@dakly/db/schema/ai';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { TenantDatabase } from '../platform/database/tenant-database';
import { AiRunsRepository, type AiRun } from './ai-runs.repository';

describe('AiRunsRepository', () => {
  const fixture = new OwnerIsolationFixture();
  const app = createDatabase(process.env.DATABASE_URL!);
  const tenant = new TenantDatabase(app.db);
  const repository = new AiRunsRepository(tenant);

  beforeAll(async () => fixture.setup());
  afterEach(async () => {
    await fixture.connection.pool.query('delete from ai_runs where store_id=any($1::uuid[])', [
      [fixture.a, fixture.b],
    ]);
  });
  afterAll(async () => {
    await app.pool.end();
    await fixture.close();
  });

  it('sums daily UTC spend per shop, including failed attempts', async () => {
    const midnight = new Date('2026-11-21T00:00:00Z');
    const previousNight = new Date('2026-11-20T23:59:59Z');
    const run = {
      purpose: 'chat_reply',
      tier: 'reply',
      model: 'gpt-6.1-terra',
      promptVersion: 'chat-reply.v1',
      outcome: 'completed',
      costMicroUsd: 300,
    } satisfies AiRun;

    await repository.insert(fixture.a, { ...run, createdAt: previousNight });
    await repository.insert(fixture.a, {
      ...run,
      createdAt: midnight,
      outcome: 'timeout',
      costMicroUsd: 100,
    });
    await repository.insert(fixture.a, { ...run, createdAt: midnight });
    await repository.insert(fixture.b, { ...run, createdAt: midnight });

    expect(await repository.spentSince(fixture.a, midnight)).toBe(400);
    expect(await repository.spentSince(fixture.b, midnight)).toBe(300);
  });

  it('records the selected store and keeps the run hidden from other stores', async () => {
    const run = {
      storeId: fixture.b,
      purpose: 'chat_reply',
      tier: 'reply',
      model: 'gpt-6.1-terra',
      promptVersion: 'chat-reply.v1',
      outcome: 'completed',
      costMicroUsd: 1768,
    } satisfies AiRun & { storeId: string };

    const id = await repository.insert(fixture.a, run);
    expect(await fixture.row('ai_runs', id)).toMatchObject({
      store_id: fixture.a,
      prompt_version: run.promptVersion,
    });
    const findRuns = (storeId: string) =>
      tenant.forStore(storeId, (transaction) => transaction.select({ id: aiRuns.id }).from(aiRuns));
    expect(await findRuns(fixture.a)).toEqual([{ id }]);
    expect(await findRuns(fixture.b)).toEqual([]);

    const ownerRepository = new AiRunsRepository(new TenantDatabase(fixture.connection.db));
    expect(await ownerRepository.find(fixture.a, id)).toEqual({
      purpose: run.purpose,
      outcome: run.outcome,
    });
    expect(await ownerRepository.find(fixture.b, id)).toBeUndefined();
  });
});
