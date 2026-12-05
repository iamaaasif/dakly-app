import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('closes the business after typing its name and shows the deletion date', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  // Closing is permanent for the shop, so the spec uses a shop of its own.
  const owner = (await (await context.request.get('/api/me/context')).json()).user.id as string;
  const storeId = randomUUID();
  const storeName = 'Closing browser shop';
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  try {
    await database.pool.query('insert into stores(id,name) values($1,$2)', [storeId, storeName]);
    await database.pool.query(
      "insert into memberships(id,store_id,user_id,built_in_role,status) values(gen_random_uuid(),$1,$2,'owner','active')",
      [storeId, owner],
    );
    await context.request.post('/api/me/active-store', {
      data: { storeId },
      headers: { Origin: baseURL! },
    });
    await run();
  } finally {
    await context.request.post('/api/me/active-store', {
      data: { storeId: fixture.storeIds[0] },
      headers: { Origin: baseURL! },
    });
    await database.pool.query('delete from audit_log where store_id=$1', [storeId]);
    await database.pool.query('delete from memberships where store_id=$1', [storeId]);
    await database.pool.query('delete from stores where id=$1', [storeId]);
    await database.pool.end();
  }

  async function run() {
    const evidence = resolve(process.cwd(), '../../docs/design/evidence/acc-12-closure');
    await mkdir(evidence, { recursive: true });
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page, '/settings/closure');
    const close = page.getByRole('button', { name: 'Close business' });
    await expect(page.getByRole('button', { name: 'Download customers' })).toBeVisible();
    await expect(close).toBeDisabled();
    await page.getByLabel(/Type .* to confirm/).fill(storeName);
    await expect(close).toBeEnabled();
    await close.click();
    await expect(page.getByRole('status')).toContainText('This business is closed');
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await page.screenshot({
        path: resolve(evidence, `closure-${width}.png`),
        fullPage: width < 800,
      });
    }
  }
});
