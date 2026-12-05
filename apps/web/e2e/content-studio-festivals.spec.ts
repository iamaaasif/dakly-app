import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect, type Page } from '@playwright/test';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve(process.cwd(), '../../docs/design/evidence/soc-6-festival-ideas');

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

test('offers festivals that are coming up and fills the form from one', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([
    {
      name: 'dakly_session',
      value: fixture.token,
      url: baseURL!,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  await page.clock.setFixedTime(new Date('2026-11-29T10:00:00+06:00'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page, '/content-studio');
  const victory = page.getByRole('button', { name: /Victory Day/ });
  await expect(victory).toContainText('in 17 days');
  await capture(page, 'create');
  await victory.click();
  await expect(page.getByLabel(/Anything else Dakly should know/)).toHaveValue(
    'Victory Day, Dec 16',
  );
  await expect(page.getByRole('button', { name: 'Festival greeting' })).toBeVisible();
});
