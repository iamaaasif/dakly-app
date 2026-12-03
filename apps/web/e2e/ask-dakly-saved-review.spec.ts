import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

test('reviews saved product price and stock changes in the private conversation', async ({
  page,
  context,
  baseURL,
}) => {
  const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = storeIds;
  const threadId = randomUUID();
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const productReview = [
    {
      productId: randomUUID(),
      name: 'ঢাকাই জামদানি',
      version: 4,
      price: { before: 120000, after: 110000 },
      stock: { variantId: randomUUID(), before: 12, reserved: 3, after: 10 },
    },
  ];
  try {
    await database.pool.query(
      `insert into assistant_messages (id,store_id,user_id,thread_id,role,content,data_used)
       select gen_random_uuid(),store_id,user_id,$2,entry.role,entry.content,entry.metadata
       from memberships join (values ('user','জামদানির দাম ও স্টক বদলান','{}'::jsonb),
         ('assistant','পরিবর্তন দেখে নিন।',$3::jsonb)) entry(role,content,metadata)
       on true where store_id=$1 and built_in_role='owner' and status='active'`,
      [storeId, threadId, JSON.stringify({ sources: ['Your products'], productReview })],
    );
    await context.addCookies([
      { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
    ]);
    const selected = await context.request.post('/api/me/active-store', {
      data: { storeId },
      headers: { Origin: baseURL! },
    });
    expect(selected.status()).toBe(204);
    await page.goto(`/ask-dakly?thread=${threadId}`);
    const action = page.getByRole('button', { name: 'View proposed changes' });
    await expect(action).toBeVisible();
    await page.reload();
    await action.click();
    const review = page.getByRole('dialog', { name: 'Proposed product changes' });
    await expect(review.getByText('ঢাকাই জামদানি')).toBeVisible();
    await expect(review.getByText('৳1,200 to ৳1,100')).toBeVisible();
    await expect(review.getByText('12 to 10')).toBeVisible();
    await expect(review.getByRole('button', { name: 'Apply' })).toHaveCount(0);
    const evidence = 'e2e-artifacts/home-6-saved-review';
    await mkdir(evidence, { recursive: true });
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.screenshot({
        path: `${evidence}/saved-review-${width}.png`,
        animations: 'disabled',
      });
    }
  } finally {
    await database.pool.query('delete from assistant_messages where store_id=$1 and thread_id=$2', [
      storeId,
      threadId,
    ]);
    await database.pool.end();
  }
});
