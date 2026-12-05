import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { seedMessengerPage } from './campaign-fixtures';
import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve(process.cwd(), '../../docs/design/evidence/soc-9-content-studio');

async function capture(page: Page, name: string) {
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(width - 1, height - 1);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(0);
    await page.screenshot({
      path: resolve(evidence, `${name}-${width}.png`),
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('uses a saved message in a campaign and counts the Library', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const storeId = fixture.storeIds[0];
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const pageId = randomUUID();
  try {
    await context.addCookies([
      {
        name: 'dakly_session',
        value: fixture.token,
        url: baseURL!,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await seedMessengerPage(database.pool, storeId, pageId);
    await database.pool.query(
      `insert into content_pieces(id,store_id,kind,language,body,created_at,updated_at) values
         (gen_random_uuid(),$1,'facebook_post','bn','Urban Trend-এ নতুন এসেছে: শীতের কটন কুর্তি।','2026-11-04T06:00:00Z','2026-11-04T06:00:00Z'),
         (gen_random_uuid(),$1,'whatsapp','banglish','Hi, Urban Trend-এ চলছে special sale: winter Panjabi. Order করতে inbox করুন।','2026-11-02T06:00:00Z','2026-11-02T06:00:00Z'),
         (gen_random_uuid(),$1,'sms','en','Urban Trend: Back in stock: Silk scarves in 6 colours.','2026-10-21T06:00:00Z','2026-10-21T06:00:00Z')`,
      [storeId],
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page, '/content-studio?tab=library');
    await expect(page.getByRole('link', { name: /Library \(3\)/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Use in campaign' })).toHaveCount(2);
    await capture(page, 'library');

    await page
      .getByRole('article')
      .filter({ hasText: 'Back in stock' })
      .getByRole('link', { name: 'Use in campaign' })
      .click();
    await expect(page).toHaveURL(/\/campaigns\/new\?piece=/);
    await expect(page.getByText(/saved writing will be the message/)).toBeVisible();
    await capture(page, 'campaign-start');

    await page.getByRole('button', { name: 'Create Messenger message' }).click();
    await page.getByLabel('Campaign name').fill('Silk scarves back');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/campaigns\/[0-9a-f-]{36}/);
    await openPage(page, `${new URL(page.url()).pathname}?step=content`);
    await expect(page.getByLabel('Message', { exact: true })).toHaveValue(
      /Silk scarves in 6 colours/,
    );
  } finally {
    await database.pool.query(
      'delete from campaigns where store_id=$1 and channel_connection_id=$2',
      [storeId, pageId],
    );
    await database.pool.query('delete from channel_connections where store_id=$1 and id=$2', [
      storeId,
      pageId,
    ]);
    await database.pool.end();
  }
});
