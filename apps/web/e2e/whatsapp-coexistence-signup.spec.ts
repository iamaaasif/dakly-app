import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('the WhatsApp sign-up dialog offers a new number or the WhatsApp Business app number', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const dir = resolve('e2e-artifacts/chn-14-whatsapp-coexistence-signup');
  await mkdir(dir, { recursive: true });
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  await page.route('**/api/channel-connections/meta/whatsapp/configuration', (route) =>
    route.fulfill({ json: { appId: '123456', configId: '654321' } }),
  );
  await page.route('https://connect.facebook.net/**', (route) =>
    route.fulfill({ contentType: 'text/javascript', body: '' }),
  );

  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openPage(page, '/integrations');
    await page
      .getByRole('region', { name: 'WhatsApp' })
      .getByRole('button', { name: 'Connect WhatsApp' })
      .click();
    const dialog = page.getByRole('dialog', { name: 'Connect WhatsApp' });
    await expect(dialog.getByRole('radio', { name: /A new number for Dakly/ })).toBeChecked();
    await page.screenshot({
      path: resolve(dir, `new-number-${width}.png`),
      animations: 'disabled',
    });

    await dialog.getByRole('radio', { name: /My WhatsApp Business app number/ }).check();
    await expect(dialog.getByText(/latest WhatsApp Business app/)).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({
      path: resolve(dir, `business-app-number-${width}.png`),
      animations: 'disabled',
    });
  }
});
