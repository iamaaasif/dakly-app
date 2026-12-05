import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve(
  process.cwd(),
  '../../docs/design/evidence/home-5-notification-preferences',
);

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
      path: resolve(evidence, `${name}-${width}x${height}.png`),
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('saves notification choices and keeps them after a reload', async ({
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
  expect(
    (
      await context.request.post('/api/me/active-store', {
        headers: { Origin: baseURL! },
        data: { storeId: fixture.storeIds[0] },
      })
    ).status(),
  ).toBe(204);
  await openPage(page, '/settings?tab=notifications');
  await expect(page.getByRole('heading', { name: 'Notifications', level: 2 })).toBeVisible();
  const minutes = page.getByLabel(/not opened after/i);
  await expect(minutes).toHaveValue('120');
  // Headless Chromium blocks notifications, so the block shows its blocked state here.
  await expect(page.getByText(/Push is blocked for Dakly in this browser/)).toBeVisible();
  await capture(page, 'defaults');

  await minutes.fill('45');
  await expect(page.getByRole('checkbox', { name: 'SMS' })).toHaveCount(0);
  await page.getByRole('radio', { name: 'Every week' }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Notification choices saved.', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel(/not opened after/i)).toHaveValue('45');
  await expect(
    page.getByRole('checkbox', { name: 'Push on this phone or computer' }),
  ).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Every week' })).toBeChecked();
  await page.evaluate(() =>
    document.querySelectorAll<HTMLElement>('[aria-label="Dismiss"]').forEach((b) => b.click()),
  );
  await capture(page, 'saved');
});

test('an owner can turn WhatsApp delivery on and off on mobile', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  const { token } = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  let enabled = false;
  await page.route('**/api/notifications/whatsapp-digest', async (route) => {
    const request = route.request();
    const contextTag = request.headers()['x-session-context'];
    if (!contextTag) throw new Error('Missing verified store context');
    if (request.method() === 'PUT') {
      const body = request.postDataJSON() as { enabled: boolean; phone?: string };
      if (body.enabled) expect(body.phone).toBe('01712345678');
      enabled = body.enabled;
    }
    await route.fulfill({
      headers: { 'x-session-context': contextTag },
      json: { enabled, maskedPhone: '01712-XXX678', availability: 'available' },
    });
  });

  await page.setViewportSize({ width: 360, height: 800 });
  await openPage(page, '/settings?tab=notifications');
  const delivery = page.getByRole('region', { name: 'WhatsApp delivery' });
  await expect(delivery.getByText(/01712-XXX678/)).toBeVisible();
  await delivery.getByLabel('Confirm your verified mobile number').fill('1712345678');
  await delivery.getByRole('button', { name: 'Turn on WhatsApp digest' }).click();
  const turnOff = delivery.getByRole('button', { name: 'Turn off WhatsApp digest' });
  await expect(turnOff).toBeVisible();
  await delivery.screenshot({ path: testInfo.outputPath('whatsapp-digest-360.png') });
  await page.setViewportSize({ width: 1440, height: 900 });
  await delivery.screenshot({ path: testInfo.outputPath('whatsapp-digest-1440.png') });
  await turnOff.click();
  await expect(delivery.getByRole('button', { name: 'Turn on WhatsApp digest' })).toBeVisible();
});
