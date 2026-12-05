import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test('reopens a saved Ask Dakly product draft without saving a product', async ({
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
  const draft = { name: 'ঢাকাই জামদানি', pricePoisha: 120000, options: [] };
  try {
    await database.pool.query(
      `insert into assistant_messages (id,store_id,user_id,thread_id,role,content,data_used)
       select gen_random_uuid(),store_id,user_id,$2,messages.role,messages.content,messages.metadata
       from memberships join (values ('user','ঢাকাই জামদানি যোগ করুন','{}'::jsonb),
         ('assistant','জামদানি যোগ করার খসড়া তৈরি আছে।',$3::jsonb)) messages(role,content,metadata)
       on true where store_id=$1 and built_in_role='owner' and status='active'`,
      [storeId, threadId, JSON.stringify({ sources: ['Your products'], productDraft: draft })],
    );
    await context.addCookies([
      { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
    ]);
    const selected = await context.request.post('/api/me/active-store', {
      data: { storeId },
      headers: { Origin: baseURL! },
    });
    expect(selected.status()).toBe(204);

    await openPage(page, `/ask-dakly?thread=${threadId}`);
    const action = page.getByRole('button', { name: 'Open the draft' });
    await expect(action).toBeVisible();
    await page.reload();
    await expect(action).toBeVisible();
    const evidence = 'e2e-artifacts/home-6-saved-draft';
    await mkdir(evidence, { recursive: true });
    for (const width of [1440, 360]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({
        path: `${evidence}/saved-draft-${width}.png`,
        animations: 'disabled',
      });
    }

    await action.click();
    await expect(page.getByRole('heading', { name: 'New product' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Title', exact: true })).toHaveValue(draft.name);
    await expect(page.getByLabel('Regular price', { exact: true })).toHaveValue('1,200');
    const saved = await database.pool.query(
      'select id from products where store_id=$1 and name=$2',
      [storeId, draft.name],
    );
    expect(saved.rows).toEqual([]);
  } finally {
    await database.pool.query('delete from assistant_messages where store_id=$1 and thread_id=$2', [
      storeId,
      threadId,
    ]);
    await database.pool.end();
  }
});
