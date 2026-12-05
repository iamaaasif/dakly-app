import { randomInt, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

const evidence = 'e2e-artifacts/cus-22-address';

async function capture(page: Page, name: string) {
  await mkdir(evidence, { recursive: true });
  await page.evaluate(async () => document.fonts.ready);
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
    const focusAddress = name === 'order-saved-address' && width === 360;
    if (focusAddress) {
      await page
        .getByRole('combobox', { name: 'Saved address' })
        .evaluate((node) => node.scrollIntoView({ block: 'center' }));
    }
    await page.screenshot({ path: `${evidence}/${name}-${width}.png`, fullPage: !focusAddress });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('saves a customer area and copies the address only for that recipient on New order', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = fixture.storeIds;
  const contactId = randomUUID();
  const phone = `017${randomInt(10000000, 99999999)}`;
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const line = 'House 12, Road 3, Dhaka';
  try {
    await database.pool.query(
      "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'Rina',$3,'manual','customer')",
      [contactId, storeId, phone],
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
      data: { storeId },
    });
    expect(selected.status()).toBe(204);

    await openPage(page, `/customers/${contactId}?tab=addresses`);
    await page.getByLabel('Name', { exact: true }).fill('Home');
    await page.getByLabel('Address', { exact: true }).fill(line);
    await page.getByRole('combobox', { name: 'Thana or area' }).fill('Dhaka');
    await page.getByRole('option', { name: 'Dhaka', exact: true }).click();
    await expect(page.getByLabel('District')).toHaveValue('Dhaka');
    await capture(page, 'profile-area');
    await page.getByRole('button', { name: 'Save address' }).click();
    await expect(page.getByText(line, { exact: true })).toBeVisible();

    await openPage(page, '/orders/new');
    await page.getByLabel('Phone', { exact: true }).fill(phone);
    const saved = page.getByRole('combobox', { name: 'Saved address' });
    await saved.click();
    await page.getByRole('option', { name: 'Home (default)' }).click();
    await expect(page.getByLabel('Address', { exact: true })).toHaveValue(line);
    await expect(page.getByRole('combobox', { name: 'City' })).toHaveText('Dhaka');
    await capture(page, 'order-saved-address');
    await page.getByRole('checkbox', { name: 'Deliver to someone else' }).click();
    await expect(saved).toHaveCount(0);
    await expect(page.getByLabel('Address', { exact: true })).toHaveValue('');
  } finally {
    await database.pool.query('delete from contacts where store_id=$1 and id=$2', [
      storeId,
      contactId,
    ]);
    await database.pool.end();
  }
});
