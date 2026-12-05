import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test('adds, snoozes and completes a customer follow-up', async ({ page, context, baseURL }) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const [shop] = fixture.storeIds;
  const contactId = randomUUID();
  const title = 'শুক্রবারে আবার কল করুন';

  try {
    await database.pool.query(
      "insert into contacts(id,store_id,name,source,kind) values ($2,$1,'রহিমা আক্তার','manual','lead')",
      [shop, contactId],
    );
    await context.addCookies([
      {
        name: 'dakly_session',
        value: fixture.token,
        url: baseURL!,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    expect(
      (
        await context.request.post('/api/me/active-store', {
          headers: { Origin: baseURL! },
          data: { storeId: shop },
        })
      ).status(),
    ).toBe(204);

    await openPage(page, `/customers/${contactId}?tab=activity`);
    await page.getByRole('button', { name: 'Add follow-up' }).click();
    await page.getByLabel('What should we follow up on?').fill(title);
    const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    await page.getByLabel('Due date and time (Dhaka)').fill(`${tomorrow}T13:00`);
    await page.getByRole('button', { name: 'Save follow-up' }).click();

    const task = page.getByRole('listitem').filter({ hasText: title });
    await expect(task.getByText('Open', { exact: true })).toBeVisible();
    const dueText = task.getByText(/^Due /);
    const before = await dueText.textContent();
    await task.getByRole('button', { name: 'Snooze 1 day' }).click();
    await expect(dueText).not.toHaveText(before!);

    const evidence = 'e2e-artifacts/cus-12';
    await mkdir(evidence, { recursive: true });
    await page.evaluate(async () => document.fonts.ready);
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      const followUps = page.getByRole('region', { name: 'Follow-ups' });
      await expect(followUps).toBeVisible();
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBeLessThanOrEqual(width);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({
        path: `${evidence}/profile-follow-ups-${width}.png`,
        fullPage: true,
      });
    }

    await task.getByRole('button', { name: 'Mark done' }).click();
    await expect(task.getByText('Done', { exact: true })).toBeVisible();
    await page.reload();
    await expect(task.getByText('Done', { exact: true })).toBeVisible();
  } finally {
    await database.pool.query('delete from contacts where store_id=$1 and id=$2', [
      shop,
      contactId,
    ]);
    await database.pool.end();
  }
});
