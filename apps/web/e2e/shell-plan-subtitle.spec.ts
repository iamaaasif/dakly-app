import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ deviceScaleFactor: 1 });

test('shows the verified shop plan beside its name at both widths', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const [storeId, otherStoreId] = fixture.storeIds;
  let subscriptionId: string | undefined;
  try {
    const { rows } = await database.pool.query<{ id: string }>(
      `insert into subscriptions (id, store_id, plan_id, status, current_period_price_poisha,
         current_period_start, current_period_end)
       select gen_random_uuid(), $1, id, 'active', 0, now(), now() + interval '30 days'
       from plans where code = 'growth'
       returning id`,
      [storeId],
    );
    subscriptionId = rows[0]?.id;
    expect(subscriptionId).toBeTruthy();
    await context.addCookies([
      {
        name: 'dakly_session',
        value: fixture.token,
        url: baseURL!,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    const selected = await context.request.post('/api/me/active-store', {
      headers: { Origin: baseURL! },
      data: { storeId },
    });
    expect(selected.status()).toBe(204);
    await openPage(page, '/dashboard');
    await expect(page.getByRole('heading', { name: 'Quick actions' })).toBeVisible();

    const chooser = page.getByRole('combobox', { name: 'Current shop' });
    await expect(chooser).toHaveAccessibleDescription('Growth plan');
    const evidence = resolve('e2e-artifacts/chat-14-plan');
    await mkdir(evidence, { recursive: true });
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect(chooser).toHaveAccessibleDescription('Growth plan');
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await page.screenshot({ path: resolve(evidence, `plan-${width}.png`) });
    }
    await chooser.selectOption(otherStoreId);
    const otherChooser = page.getByRole('combobox', { name: 'Current shop' });
    await expect(otherChooser).toHaveValue(otherStoreId);
    await expect(page.getByText('Growth plan')).toHaveCount(0);
  } finally {
    // Other specs share this session and expect the first shop to stay selected.
    await context.request.post('/api/me/active-store', {
      headers: { Origin: baseURL! },
      data: { storeId },
    });
    if (subscriptionId) {
      await database.pool.query('delete from subscriptions where id = $1', [subscriptionId]);
    }
    await database.pool.end();
  }
});
