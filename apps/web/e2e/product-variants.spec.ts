import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import type { ProductResponse } from '@dakly/contracts/products';
import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('builds a variants grid and records inline stock edits', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const name = 'Cotton T-shirt variants fixture';
  let productId: string | undefined;
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  async function capture(step: 2 | 3, screen: string, prepare: (width: number) => Promise<void>) {
    const evidence = resolve(process.cwd(), `../../docs/design/evidence/prod-17-${step}`);
    // CI keeps only e2e-artifacts, so each screenshot is also written there.
    const ciCopy = resolve(process.cwd(), `e2e-artifacts/prod-17-${step}`);
    await mkdir(evidence, { recursive: true });
    await mkdir(ciCopy, { recursive: true });
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await prepare(width);
      await page.mouse.move(width - 1, 0);
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      for (const directory of [evidence, ciCopy])
        await page.screenshot({ path: resolve(directory, `${screen}-${width}.png`) });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  async function openValues(option: string) {
    await page.getByRole('button', { name: `+ ${option}`, exact: true }).click();
    await page.getByRole('button', { name: `Add item to ${option}` }).click();
    return page.getByRole('dialog', { name: `Add values to ${option}` });
  }
  async function capturePicker(option: string) {
    const name = `Add values to ${option}`;
    const trigger = page.getByRole('button', { name: `Add item to ${option}` });
    await capture(2, `${option.toLowerCase()}-values`, async () => {
      await page.keyboard.press('Escape');
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await expect(page.getByRole('dialog', { name })).toBeInViewport({ ratio: 0.9 });
    });
  }
  async function expectStock(label: string, value: string, code?: string) {
    await expect(page.getByLabel(`Available stock for ${label}`, { exact: true })).toHaveValue(
      value,
    );
    if (code) {
      const row = page
        .getByRole('button', { name: `Edit variant ${label}`, exact: true })
        .locator('..');
      await expect(row.getByText(code, { exact: true })).toBeVisible();
    }
  }
  async function editVariant(label: string) {
    await page.getByRole('button', { name: `Edit variant ${label}`, exact: true }).click();
    return page.getByRole('dialog', { name: `Edit ${label}`, exact: true });
  }
  async function setStock(label: string, stock: string) {
    const editor = await editVariant(label);
    await editor.getByLabel('Available stock', { exact: true }).fill(stock);
    await editor.getByRole('button', { name: 'Done' }).click();
  }
  async function loadProduct() {
    const response = await context.request.get(`/api/products/${productId}`);
    expect(response.status()).toBe(200);
    return (await response.json()) as ProductResponse;
  }
  try {
    const session = await (await context.request.get('/api/me/context')).json();
    const activated = await context.request.fetch('/api/me/active-store', {
      method: 'POST',
      data: { storeId: fixture.storeIds[0] },
      headers: { Origin: baseURL!, 'X-Session-Context': session.contextTag },
    });
    expect(activated.status()).toBe(204);

    await openPage(page, '/products/new');
    await page.getByLabel('Title', { exact: true }).fill(name);
    await page.getByLabel('Regular price', { exact: true }).fill('1200');
    await page.getByLabel('Product cost', { exact: true }).fill('650');
    await page.getByLabel('Available stock', { exact: true }).fill('12');
    await page.getByLabel('SKU (stock keeping unit)').fill('UT-TS-01');
    await expect(page.getByText('Profit')).toBeVisible();
    await capture(2, 'no-options', () =>
      page.getByRole('heading', { name: 'Variations' }).scrollIntoViewIfNeeded(),
    );

    await page.getByRole('button', { name: /Suggest options/ }).click();
    await expect(page.getByRole('button', { name: 'Add all' })).toBeVisible();
    await capture(2, 'suggest-options', () =>
      page.getByRole('button', { name: 'Add all' }).scrollIntoViewIfNeeded(),
    );
    await page.getByRole('button', { name: 'Dismiss' }).click();

    const colors = await openValues('Color');
    await colors.getByRole('checkbox', { name: 'Black', exact: true }).check();
    await colors.getByRole('checkbox', { name: 'White', exact: true }).check();
    for (const color of ['Red', 'Blue'])
      await colors.getByRole('checkbox', { name: color, exact: true }).uncheck();
    await capturePicker('Color');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();

    await page.getByRole('button', { name: 'Edit Color' }).click();
    await capture(2, 'edit-color', () => page.getByLabel('Option name').scrollIntoViewIfNeeded());
    await page.getByRole('button', { name: 'Cancel option changes' }).click();

    const sizes = await openValues('Size');
    for (const size of ['S', 'M', 'L'])
      await sizes.getByRole('checkbox', { name: size, exact: true }).check();
    for (const size of ['XL', 'XXL'])
      await sizes.getByRole('checkbox', { name: size, exact: true }).uncheck();
    await capturePicker('Size');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Apply', exact: true }).click();

    const materials = await openValues('Material');
    await materials.getByRole('checkbox', { name: 'Select all' }).check();
    await expect(materials.getByRole('checkbox', { name: 'Cotton', exact: true })).toBeChecked();
    await capturePicker('Material');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cancel option changes' }).click();

    const moveSize = page.getByRole('button', { name: 'Move Size' });
    // A drag only works while both rows are on screen, so centre the list first.
    await page
      .getByRole('list', { name: 'Product options' })
      .evaluate((list) => list.scrollIntoView({ block: 'center' }));
    await moveSize.dragTo(page.getByRole('button', { name: 'Move Color' }));
    await expectStock('S / Black', '12');
    await moveSize.press('ArrowDown');
    await expectStock('Black / S', '12', 'UT-TS-01');
    await page.getByRole('button', { name: 'Expand White variants' }).click();
    const stocks: [string, string][] = [
      ['Black / M', '20'],
      ['Black / L', '8'],
      ['White / S', '12'],
      ['White / M', '20'],
    ];
    for (const [label, stock] of stocks) await setStock(label, stock);
    await page.getByLabel('Show by').selectOption('Size');
    await expect(page).toHaveURL(/groupBy=Size/);
    const medium = page.getByRole('region', { name: 'M variants', exact: true });
    await expect(medium.getByText('40 available', { exact: true })).toBeVisible();
    await medium.getByRole('button', { name: 'Expand M variants' }).click();
    await expect(medium.getByRole('button', { name: 'Edit M variants', exact: true })).toHaveCount(
      0,
    );
    const groupSelection = medium.getByRole('checkbox', { name: 'Select all M variants' });
    await groupSelection.check();
    await page.getByRole('button', { name: 'Set regular price', exact: true }).click();
    await page.getByLabel('Set regular price', { exact: true }).fill('1350');
    await page.getByRole('button', { name: 'Apply to 2', exact: true }).click();
    await groupSelection.uncheck();
    await expect(medium.getByLabel('Price for Black / M', { exact: true })).toHaveValue('1350');
    await expect(medium.getByLabel('Price for White / M', { exact: true })).toHaveValue('1350');
    await expect(page.getByLabel('Price for Black / S', { exact: true })).toHaveValue('1200');
    await page.getByLabel('Select Black / S').click();
    await page.getByLabel('Select Black / M').click();
    await expect(page.getByText('2 selected')).toBeVisible();
    await capture(3, 'grouped-variants', async (width) => {
      if (width === 360) await expect(medium.getByText(/৳.*pcs/).first()).toBeVisible();
      await medium.scrollIntoViewIfNeeded();
    });
    await page.getByLabel('Show by').selectOption('Color');

    const created = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/products') &&
        response.request().method() === 'POST' &&
        response.status() === 201,
    );
    await page.getByRole('button', { name: 'Create', exact: true }).click();
    productId = ((await (await created).json()) as ProductResponse).id;
    await expect(page).toHaveURL(new RegExp(`/products/${productId}$`));
    await expectStock('Black / S', '12');
    await capture(3, 'edit-variant', async () => {
      const existing = page.getByRole('dialog', { name: 'Edit Black / S', exact: true });
      const editor = (await existing.isVisible()) ? existing : await editVariant('Black / S');
      await expect(editor.getByLabel('Regular price', { exact: true })).toBeVisible();
      await expect(editor.getByLabel('Barcode', { exact: true })).toBeVisible();
    });
    await page
      .getByRole('dialog', { name: 'Edit Black / S', exact: true })
      .getByRole('button', { name: 'Cancel' })
      .click();
    const first = await loadProduct();
    expect(first.variants).toHaveLength(6);
    expect(first.variants.find(({ title }) => title === 'Black / M')?.onHand).toBe(20);

    await moveSize.press('ArrowUp');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
    await expect
      .poll(async () => (await loadProduct()).options.map(({ name }) => name))
      .toEqual(['Size', 'Color']);
    const reordered = await loadProduct();
    for (const original of first.variants)
      expect(reordered.variants.find(({ id }) => id === original.id)).toMatchObject({
        optionValues: original.optionValues,
        onHand: original.onHand,
        pricePoisha: original.pricePoisha,
        costPoisha: original.costPoisha,
        sku: original.sku,
      });
    await expect(
      page
        .getByRole('button', { name: 'Save', exact: true })
        .and(page.locator(':disabled:not([aria-busy="true"])')),
    ).toBeVisible();
    await page.reload();
    await expectStock('S / Black', '12', 'UT-TS-01');
    await moveSize.press('ArrowDown');
    await setStock('Black / S', '9');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Why did the stock change?' })).toHaveCount(0);
    await expect
      .poll(async () => (await loadProduct()).variants.find((v) => v.title === 'Black / S')?.onHand)
      .toBe(9);
    const reasons = await database.pool.query(
      `select m.reason, m.quantity from stock_movements m join product_variants v on v.id = m.variant_id
       where v.product_id = $1 and m.kind = 'adjust' and m.reason = 'Product inventory updated'`,
      [productId],
    );
    expect(reasons.rows).toHaveLength(1);
    expect(Number(reasons.rows[0].quantity)).toBe(-3);
  } finally {
    try {
      if (productId) {
        const store = fixture.storeIds[0];
        const variants = `select id from product_variants where store_id=$1 and product_id=$2`;
        await database.pool.query(`delete from stock_movements where variant_id in (${variants})`, [
          store,
          productId,
        ]);
        await database.pool.query(
          "delete from outbox_events where store_id=$1 and payload->>'productId'=$2",
          [store, productId],
        );
        await database.pool.query(
          'delete from product_variants where store_id=$1 and product_id=$2',
          [store, productId],
        );
        await database.pool.query('delete from products where store_id=$1 and id=$2', [
          store,
          productId,
        ]);
      }
    } finally {
      await database.pool.end();
    }
  }
});
