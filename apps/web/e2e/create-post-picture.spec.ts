import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect, type Page } from '@playwright/test';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve(process.cwd(), '../../docs/design/evidence/soc-12-picture-step');
const sample = resolve(process.cwd(), '../../docs/design/evidence/soc-11-post-pictures');
const productId = '44444444-4444-4444-8444-444444444444';

async function capture(page: Page, name: string, directory = evidence) {
  await mkdir(directory, { recursive: true });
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
      path: resolve(directory, `${name}-${width}.png`),
      animations: 'disabled',
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('draws the post picture in a style and changes it by prompt', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const storeId = fixture.storeIds[0];
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  await context.request.post('/api/me/active-store', {
    data: { storeId },
    headers: { Origin: baseURL! },
  });
  const { contextTag } = await (await context.request.get('/api/me/context')).json();
  const headers = { 'x-session-context': contextTag };
  // The real model is not called in tests; the pictures are saved results from the SOC-11 evidence.
  const requests: Record<string, unknown>[] = [];
  await page.route('**/api/products?limit=50', (route) =>
    route.fulfill({
      headers,
      json: { items: [{ id: productId, name: 'Ladies High Heel Sandal' }], nextCursor: null },
    }),
  );
  await page.route('**/api/content-pieces/generate', (route) =>
    route.fulfill({
      headers,
      json: {
        options: ['New high heel sandals, 15% off.'],
        aiRunId: '00000000-0000-4000-8000-000000000001',
      },
    }),
  );
  await page.route('**/api/post-pictures', (route) => {
    requests.push(route.request().postDataJSON());
    const id = `00000000-0000-4000-8000-00000000000${requests.length}`;
    return route.fulfill({ headers, json: { id, url: `/test-pictures/${requests.length}.jpg` } });
  });
  await page.route('**/test-pictures/*.jpg', async (route) =>
    route.fulfill({
      contentType: 'image/jpeg',
      body: await readFile(resolve(sample, `case-1-result.jpg`)),
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page, '/social/posts/new');
  await page.getByRole('combobox', { name: 'Product' }).click();
  await page.getByRole('option', { name: 'Ladies High Heel Sandal' }).click();
  await page.getByRole('button', { name: /Write my Post/ }).click();
  const post = page.getByRole('textbox', { name: 'Post text' });
  await expect(post).toHaveValue(/New high heel sandals/);
  await post.fill('New high heel sandals, 15% off. Cash on delivery.');
  await page.getByRole('button', { name: /Continue to Picture/ }).click();

  await expect(page.getByRole('heading', { name: 'Make the picture' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clean', pressed: true })).toBeVisible();
  const preview = page.getByRole('complementary', { name: 'Live preview' });
  await expect(preview.locator('img')).toBeVisible();
  expect(requests).toMatchObject([{ productId, style: 'clean', instructions: [] }]);
  await capture(page, 'picture-clean');

  await page.getByRole('button', { name: 'Sale' }).click();
  await expect(page.getByRole('button', { name: 'Sale', pressed: true })).toBeVisible();
  await expect(preview.locator('img')).toBeVisible();
  await page.getByLabel('What should Dakly AI change?').fill('softer colours');
  await page.getByRole('button', { name: 'Send the change' }).click();
  await expect.poll(() => requests.length).toBe(3);
  expect(requests[2]).toMatchObject({ style: 'sale', instructions: ['softer colours'] });
  await capture(page, 'picture-changed');
  await checkPhotoTools(page, headers);
});

async function checkPhotoTools(page: Page, headers: Record<string, string>) {
  await page.route('**/api/post-photo-tools', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ headers, json: { enabled: true } });
    expect(route.request().postDataJSON()).toMatchObject({
      shape: 'story',
      removeBackground: true,
      priceProductId: productId,
    });
    return route.fulfill({
      headers,
      json: {
        id: '00000000-0000-4000-8000-000000000099',
        url: '/test-pictures/edited.jpg',
      },
    });
  });
  await page.getByLabel('Photo file').setInputFiles(resolve(sample, 'case-1-result.jpg'));
  const tools = page.getByRole('region', { name: 'Photo tools' });
  await expect(tools).toBeVisible();
  await tools.getByRole('combobox', { name: 'Size' }).click();
  await page.getByRole('option', { name: 'Story' }).click();
  await tools.getByRole('checkbox', { name: 'Remove background' }).check();
  await tools.getByRole('checkbox', { name: 'Add product price' }).check();
  await tools.getByRole('button', { name: 'Preview edits' }).click();
  await expect(tools.getByRole('img', { name: 'Edited photo preview' })).toBeVisible();
  await capture(page, 'photo-tools', resolve(process.cwd(), 'e2e-artifacts/soc-6-photo-tools'));
  await tools.getByRole('button', { name: 'Use edited photo' }).click();
  await expect(
    page.getByRole('complementary', { name: 'Live preview' }).locator('img'),
  ).toHaveAttribute('src', '/test-pictures/edited.jpg');
}
