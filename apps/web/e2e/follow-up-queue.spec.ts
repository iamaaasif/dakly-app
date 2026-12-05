import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test('lists shop follow-ups by due date and opens the customer', async ({
  page,
  context,
  baseURL,
}) => {
  const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = storeIds;
  const contactId = randomUUID();
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);

  try {
    await database.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values($1,$2,'রিনা আক্তার','manual','lead')",
      [contactId, storeId],
    );
    await database.pool.query(
      `insert into tasks(id,store_id,contact_id,title,due_at) values
       (gen_random_uuid(),$1,$2,'Confirm delivery',now()),
       (gen_random_uuid(),$1,$2,'Check last order',now()-interval '2 days')`,
      [storeId, contactId],
    );
    await context.addCookies([
      { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
    ]);
    const active = await context.request.post('/api/me/active-store', {
      headers: { Origin: baseURL! },
      data: { storeId },
    });
    expect(active.status()).toBe(204);
    await openPage(page, '/customers');
    await page.getByRole('link', { name: 'Follow-ups', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Follow-ups' })).toBeVisible();
    await expect(page.getByText('Confirm delivery', { exact: true })).toBeVisible();
    await expect(page.getByText('Check last order', { exact: true })).toHaveCount(0);
    await page.getByRole('tab', { name: 'Overdue' }).click();
    await expect(page).toHaveURL(/\/customers\/follow-ups\?bucket=overdue$/);
    await expect(page.getByText('Check last order', { exact: true })).toBeVisible();

    const evidence = 'e2e-artifacts/cus-12-queue';
    await mkdir(evidence, { recursive: true });
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `${evidence}/follow-up-queue-${width}.png`, fullPage: true });
    }

    await page.getByRole('link', { name: 'Open customer' }).click();
    await expect(page).toHaveURL(`/customers/${contactId}?tab=activity`);
  } finally {
    await database.pool.query('delete from contacts where store_id=$1 and id=$2', [
      storeId,
      contactId,
    ]);
    await database.pool.end();
  }
});
