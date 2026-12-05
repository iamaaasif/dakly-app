import { randomInt, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('saves a second address on the profile and moves the default', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const [shop] = fixture.storeIds;
  const contactId = randomUUID();
  try {
    await database.pool.query(
      `insert into contacts(id,store_id,name,phone,source,kind) values ($2,$1,'রহিমা আক্তার',$3,'manual','customer')`,
      [shop, contactId, `017${randomInt(10000000, 99999999)}`],
    );
    await database.pool.query(
      `insert into contact_addresses(id,store_id,contact_id,label,address_line,district,is_default)
       values (gen_random_uuid(),$1,$2,'Home','বাড়ি ১২, মিরপুর ১০','Dhaka',true)`,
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
    const selected = await context.request.post('/api/me/active-store', {
      headers: { Origin: baseURL! },
      data: { storeId: shop },
    });
    expect(selected.status()).toBe(204);

    await openPage(page, `/customers/${contactId}?tab=addresses`);
    await expect(page.getByText('বাড়ি ১২, মিরপুর ১০')).toBeVisible();
    await expect(page.getByText('Default', { exact: true })).toBeVisible();
    await page.getByLabel('Name', { exact: true }).fill('Office');
    await page.getByLabel('Address', { exact: true }).fill('Gulshan 2, Dhaka');
    await page.getByRole('button', { name: 'Save address' }).click();
    await expect(page.getByText('Gulshan 2, Dhaka')).toBeVisible();
    await page.getByRole('button', { name: 'Make default' }).click();
    await expect(page.getByRole('button', { name: 'Make default' })).toHaveCount(1);
    await expect(page.getByText('Default', { exact: true })).toHaveCount(1);

    await page.evaluate(async () => document.fonts.ready);
    const evidence = process.env.CUS13_EVIDENCE;
    if (evidence) await mkdir(evidence, { recursive: true });
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      if (evidence)
        await page.screenshot({ path: resolve(evidence, `addresses-${width}x${height}.png`) });
    }
  } finally {
    await database.pool.query('delete from contacts where store_id=$1 and id=$2', [
      shop,
      contactId,
    ]);
    await database.pool.end();
  }
});
