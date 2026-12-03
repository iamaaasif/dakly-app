import { randomUUID } from 'node:crypto';

import { expect, test } from '@playwright/test';

import { FakeChatServer } from './fake-chat-server';

test.use({ locale: 'bn-BD' });

const server = new FakeChatServer();
test.beforeAll(() => server.start());
test.afterAll(() => server.stop());

test('an offline shop shows a page greeting and accepts a photo and callback request', async ({
  page,
}) => {
  const uploadId = randomUUID();
  const photo = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jG1sAAAAASUVORK5CYII=',
    'base64',
  );
  const uploadUrl = `${server.url}/store-photo`;
  const pageUrl = `${server.url}/page`;
  await page.route('**/public/website-chat/session', (route) =>
    route.fulfill({
      json: {
        visitorToken: 'visitor-token',
        expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
        botCheckSiteKey: null,
        isAiLive: false,
        widget: {
          color: '#1a7f5a',
          greeting: 'আমাদের দোকানে স্বাগতম',
          hoursMessage: 'সকাল ১০টা থেকে আমরা উত্তর দেব',
          position: 'right',
          pageGreetings: [{ path: '/page', greeting: 'এই পণ্যের ব্যাপারে প্রশ্ন করুন' }],
        },
      },
    }),
  );
  await page.route('**/public/website-chat/uploads', (route) =>
    route.fulfill({ json: { uploadId, uploadUrl, expiresInSeconds: 60 } }),
  );
  await page.route(uploadUrl, (route) => route.fulfill({ status: 204 }));
  await page.route('**/public/website-chat/callback', (route) =>
    route.fulfill({ json: { stored: true } }),
  );

  await page.goto(pageUrl);
  const widget = page.locator('#dakly-widget');
  await widget.getByRole('button', { name: 'চ্যাট খুলুন' }).click();
  await expect(widget.getByText('এই পণ্যের ব্যাপারে প্রশ্ন করুন')).toBeVisible();
  await expect(widget.getByText('আমাদের দোকানে স্বাগতম')).toHaveCount(0);
  await expect(widget.getByText('সকাল ১০টা থেকে আমরা উত্তর দেব')).toBeVisible();

  const photoBytes = page.waitForRequest((request) => request.url() === uploadUrl);
  const sent = page.waitForRequest(
    (request) => request.url().endsWith('/messages') && request.method() === 'POST',
  );
  await widget.locator('input[type="file"]').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: photo,
  });
  const upload = await photoBytes;
  expect(upload.method()).toBe('PUT');
  expect(upload.postDataBuffer()).toEqual(photo);
  expect((await sent).postDataJSON()).toMatchObject({ uploadIds: [uploadId], pageUrl });
  await expect(widget.getByRole('img', { name: 'আপনার পাঠানো ছবি' })).toBeVisible();

  const callback = page.waitForRequest((request) => request.url().endsWith('/callback'));
  await widget.getByRole('button', { name: 'কল ব্যাক চান' }).click();
  await widget.getByRole('textbox', { name: 'আপনার নম্বর দিন, আমরা কল করব' }).fill('01712345678');
  await widget.getByRole('textbox', { name: 'কখন কল করবেন বা কী বিষয়ে (ঐচ্ছিক)' }).fill('দুপুরে');
  await widget.getByRole('button', { name: 'কল চাই' }).click();
  expect((await callback).postDataJSON()).toMatchObject({
    phone: '01712345678',
    note: 'দুপুরে',
    language: 'bn',
    pageUrl,
  });
  await expect(widget.getByText('ধন্যবাদ। আমরা আপনাকে কল করব')).toBeVisible();
});
