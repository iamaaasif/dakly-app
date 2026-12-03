import { randomUUID } from 'node:crypto';

import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { WeeklyPlanItem } from '@dakly/contracts/content-writing';
import { createDatabase } from '@dakly/db/client';

import { OwnerIsolationFixture } from '../../test/owner-isolation-fixture';
import { TenantDatabase } from '../platform/database/tenant-database';
import { ContentRepository } from './content.repository';

describe('weekly content plans', () => {
  const fixture = new OwnerIsolationFixture();
  const repository = new ContentRepository(fixture.tenant);
  const now = new Date('2026-12-03T04:00:00Z');
  const items: WeeklyPlanItem[] = ['2026-12-03', '2026-12-05', '2026-12-07'].map((day) => ({
    day,
    kind: 'facebook_post',
    idea: 'New arrival',
    title: 'নতুন স্কার্ফ দেখান',
    productId: null,
    productName: null,
  }));

  beforeAll(() => fixture.setup());
  afterAll(() => fixture.close());

  it('shares the complete plan on approval and preserves the first approval on retried requests', async () => {
    const draft = await repository.saveWeeklyPlan(fixture.a, fixture.userA, {
      aiRunId: randomUUID(),
      items,
    });
    if (!draft) throw new Error('Expected a draft weekly plan');
    expect(await repository.latestSharedPlan(fixture.a)).toBeUndefined();
    expect(
      await repository.approveWeeklyPlan(fixture.b, fixture.userA, draft.id, now),
    ).toBeUndefined();
    expect(
      await repository.approveWeeklyPlan(fixture.a, fixture.userB, draft.id, now),
    ).toBeUndefined();

    const approved = await repository.approveWeeklyPlan(fixture.a, fixture.userA, draft.id, now);
    const retried = await repository.approveWeeklyPlan(
      fixture.a,
      fixture.userA,
      draft.id,
      new Date('2026-12-04T04:00:00Z'),
    );
    expect(approved).toMatchObject({ id: draft.id, items, approvedAt: now });
    expect(retried).toEqual(approved);
    expect(await repository.latestSharedPlan(fixture.a)).toEqual(approved);
    expect(await repository.latestSharedPlan(fixture.b)).toBeUndefined();

    const app = createDatabase(process.env.DATABASE_URL!);
    try {
      const tenant = new TenantDatabase(app.db);
      const plans = (storeId: string) =>
        tenant.forStore(storeId, (tx) => tx.execute(sql`select id from content_weekly_plans`));
      expect((await plans(fixture.a)).rows).toEqual([{ id: draft.id }]);
      expect((await plans(fixture.b)).rows).toEqual([]);
    } finally {
      await app.pool.end();
    }
  });
});
