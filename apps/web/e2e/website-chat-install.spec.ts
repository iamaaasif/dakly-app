import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect, type Page } from '@playwright/test';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve(process.cwd(), '../../docs/design/evidence/wsc-6-install-screen');

async function capture(page: Page, name: string) {
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(0);
    await page.screenshot({
      path: resolve(evidence, `${name}-${width}.png`),
      animations: 'disabled',
      fullPage: width < 600,
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('a shop adds website chat, sees the code once, and later sees only the key hint', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page, '/integrations');
  const card = page.getByRole('region', { name: 'Website chat' });
  await expect(card).toBeVisible();
  await capture(page, 'empty');

  await card.getByRole('button', { name: 'Add to your website' }).click();
  const dialog = page.getByRole('dialog', { name: 'Chat on your website' });
  await dialog.getByLabel('Websites').fill('shop.example.com');
  await dialog.getByLabel('Message when nobody is here').fill('We reply from 10am');
  await capture(page, 'dialog');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText(/data-site-key="dk_site_/)).toBeVisible();
  await capture(page, 'code');

  await page.reload();
  await expect(
    page.getByRole('region', { name: 'Website chat' }).getByText(/Key ending in/),
  ).toBeVisible();
  await expect(page.getByText(/data-site-key/)).toHaveCount(0);
  await capture(page, 'later');
});
