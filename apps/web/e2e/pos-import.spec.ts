import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve(process.cwd(), 'e2e-artifacts/cus-9');

async function capture(page: Page, name: string) {
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({
      path: resolve(evidence, `${name}-${width}.png`),
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function removeImportRows(
  database: ReturnType<typeof createDatabase>,
  storeId: string,
  importId: string | undefined,
) {
  if (!importId) return;
  await database.pool.query(
    `with removed as (
      delete from imports where store_id=$1 and id=$2 returning file_id,report_file_id
    )
    delete from files where store_id=$1 and id in (
      select file_id from removed union select report_file_id from removed
    )`,
    [storeId, importId],
  );
}

test('previews and imports POS sales from Contacts', async ({ page, context, baseURL }) => {
  const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: string[];
  };
  const storeId = storeIds[0]!;
  const buyer = randomUUID();
  const receipt = `browser-${randomUUID()}`;
  const phone = '01710106009';
  const amountColumn = 'CounterSalePaidAmountInTaka'.repeat(4);
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  let importId: string | undefined;
  let insertedCounter = false;
  try {
    const counter = await database.pool.query(
      'insert into store_counters(store_id) values($1) on conflict do nothing returning store_id',
      [storeId],
    );
    insertedCounter = counter.rowCount === 1;
    await database.pool.query(
      "insert into contacts(id,store_id,name,source,kind,phone) values($1,$2,'Rahima Akter','manual','customer',$3)",
      [buyer, storeId, phone],
    );
    await context.addCookies([
      { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
    ]);
    const { contextTag } = await (await context.request.get('/api/me/context')).json();
    const active = await context.request.post('/api/me/active-store', {
      data: { storeId },
      headers: { Origin: baseURL!, 'X-Session-Context': contextTag },
    });
    expect(active.status()).toBe(204);
    await page.setViewportSize({ width: 360, height: 800 });
    await openPage(page, '/contacts');
    await page.getByRole('button', { name: 'Add contact', exact: true }).first().click();
    await page.getByRole('button', { name: /Import POS sales CSV/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Import POS sales CSV' });
    await dialog.getByLabel('POS sales CSV').setInputFiles({
      name: 'sales.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        `Sale reference,Sale date,${amountColumn},Phone\n${receipt},2026-11-30,1250.50,${phone}\n${receipt}-bad,2026-11-30,100,123`,
      ),
    });
    const created = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/pos-imports' &&
        response.request().method() === 'POST',
    );
    await dialog.getByRole('button', { name: 'Continue' }).click();
    const uploaded = await created;
    expect(uploaded.status()).toBe(201);
    ({ importId } = (await uploaded.json()) as { importId: string });
    const amount = dialog.getByRole('combobox', { name: 'Amount', exact: true });
    await amount.selectOption({ label: amountColumn });
    await expect(amount).toHaveValue('2');
    await amount.press('Tab');
    await expect(dialog.getByRole('combobox', { name: 'Phone (optional)' })).toBeFocused();
    await expect
      .poll(() => dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1))
      .toBe(true);
    await dialog.getByRole('button', { name: 'Preview sales' }).click();
    const table = dialog.getByRole('table', { name: 'Sale reconciliation' });
    await expect(table.getByText('Matches a customer')).toBeVisible();
    await expect(table.getByText('Invalid row')).toBeVisible();
    await capture(page, 'pos-preview');
    await dialog.getByRole('button', { name: 'Import sales' }).click();
    await expect(dialog.getByText('Sales import complete')).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByText('1 added · 0 skipped · 1 with errors')).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'Download report' })).toBeVisible();
    await capture(page, 'pos-result');
    const { rows } = await database.pool.query(
      'select buyer_contact_id,items_subtotal_poisha from orders where store_id=$1 and external_ref=$2',
      [storeId, `pos:${receipt}`],
    );
    expect(rows).toEqual([{ buyer_contact_id: buyer, items_subtotal_poisha: '125050' }]);
  } finally {
    await removeImportRows(database, storeId, importId);
    await database.pool.query('delete from orders where store_id=$1 and external_ref=$2', [
      storeId,
      `pos:${receipt}`,
    ]);
    await database.pool.query('delete from contact_stats where store_id=$1 and contact_id=$2', [
      storeId,
      buyer,
    ]);
    await database.pool.query('delete from contacts where store_id=$1 and id=$2', [storeId, buyer]);
    if (insertedCounter)
      await database.pool.query('delete from store_counters where store_id=$1', [storeId]);
    await database.pool.end();
  }
});
