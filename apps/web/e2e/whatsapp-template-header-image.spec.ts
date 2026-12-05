import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const fileId = '5f0b7a52-3a3b-4a6e-9d8b-2f2f2f2f2f2f';
// A 1x1 PNG, enough for the browser to draw the preview.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

test('a shop adds its own header picture to a new WhatsApp template and sends it to Meta', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  const dir = resolve('e2e-artifacts/camp-49-whatsapp-template-header-image');
  await mkdir(dir, { recursive: true });
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  const seen: string[] = [];
  page.on('requestfailed', (request) =>
    seen.push(`failed ${request.method()} ${request.url()} ${request.failure()?.errorText}`),
  );
  page.on('console', (message) => seen.push(`console ${message.type()} ${message.text()}`));
  let submitted: Record<string, unknown> | null = null;
  let uploadedBytes = 0;
  // The app only accepts an answer that echoes its session context tag.
  await page.route('**/api/whatsapp-templates**', async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const reply = (json: unknown, status = 200) =>
      route.fulfill({
        status,
        json,
        headers: { 'x-session-context': request.headers()['x-session-context'] ?? '' },
      });
    if (pathname.endsWith('/header-image/upload-url'))
      return reply({ fileId, uploadUrl: 'https://files.example.test/header-upload' });
    if (request.method() === 'POST' && pathname.endsWith('/whatsapp-templates')) {
      submitted = request.postDataJSON() as Record<string, unknown>;
      return reply({}, 201);
    }
    return reply({ items: [] });
  });
  // The browser sends the picture straight to storage, so the stub answers the preflight too.
  await page.route('https://files.example.test/**', (route) => {
    if (route.request().method() === 'PUT')
      uploadedBytes = route.request().postDataBuffer()?.byteLength ?? 0;
    return route.fulfill({
      status: 200,
      body: '',
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'PUT, OPTIONS',
        'access-control-allow-headers': 'content-type',
      },
    });
  });

  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    submitted = null;
    await page.setViewportSize({ width, height });
    await openPage(page, '/integrations/whatsapp-templates');
    await page.getByRole('button', { name: /New template/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Header picture').setInputFiles({
      name: 'eid-offer.png',
      mimeType: 'image/png',
      buffer: png,
    });
    await expect(dialog.getByText('eid-offer.png')).toBeVisible();
    await expect(dialog.getByRole('img', { name: 'Header picture' })).toBeVisible();
    await dialog.getByLabel('Template name', { exact: true }).fill('eid_offer');
    await dialog.getByLabel('Message', { exact: true }).fill('ঈদ মোবারক! আজ সব পণ্যে ১০% ছাড়।');
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await dialog.getByRole('button', { name: 'Change picture' }).scrollIntoViewIfNeeded();
    await page.screenshot({
      path: resolve(dir, `form-${width}.png`),
      animations: 'disabled',
    });
    await dialog.getByRole('button', { name: 'Send to Meta for review' }).click();
    await expect
      .poll(() => submitted, { timeout: 8000 })
      .not.toBeNull()
      .catch(async (error: unknown) => {
        throw new Error(
          `${String(error)}\ndialog: ${await dialog.innerText()}\n${seen.join('\n')}`,
        );
      });
    expect(submitted).toMatchObject({
      name: 'eid_offer',
      headerImage: { fileId, contentType: 'image/png', sizeBytes: png.byteLength },
    });
    expect(uploadedBytes).toBe(png.byteLength);
  }
});
