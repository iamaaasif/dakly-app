import { randomInt } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import type { CustomerVoiceDraft } from '@dakly/contracts/customer-voice';
import { createDatabase } from '@dakly/db/client';

async function selectStore(context: BrowserContext, baseURL: string) {
  const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = storeIds;
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
  const active = await context.request.post('/api/me/active-store', {
    headers: { Origin: baseURL },
    data: { storeId },
  });
  expect(active.status()).toBe(204);
  return storeId;
}

async function openVoiceDialog(page: Page) {
  await page.goto('/contacts');
  await page.getByRole('button', { name: 'Add contact', exact: true }).click();
  await page.getByRole('button', { name: /Add by voice/ }).click();
  return page.getByRole('dialog', { name: 'Add contact by voice' });
}

test('shows elapsed time while the microphone is recording', async ({ page, context, baseURL }) => {
  await selectStore(context, baseURL!);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const audio = new AudioContext();
      const source = audio.createOscillator();
      const recording = audio.createMediaStreamDestination();
      source.connect(recording);
      source.start();
      await audio.resume();
      return recording.stream;
    };
  });
  const dialog = await openVoiceDialog(page);
  const timer = dialog.getByRole('timer', { name: 'Recording time' });
  await expect(timer).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Record voice' }).click();
  await expect(dialog.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  await expect(timer).toHaveText(/0:0[1-9]/);

  const evidence = 'e2e-artifacts/cus-10';
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${evidence}/recording-timer-${width}.png` });
  }

  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  await expect(timer).toHaveCount(0);
  await expect(dialog.getByText('Microphone recording')).toBeVisible();
});

test('reviews a voice draft and only saves after the contact form is confirmed', async ({
  page,
  context,
  baseURL,
}) => {
  const storeId = await selectStore(context, baseURL!);
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const phone = `017${randomInt(10000000, 99999999)}`;
  const draft: CustomerVoiceDraft = {
    transcript: `নাম রিনা, mobile ${phone}, Mirpur ঢাকায় address`,
    fields: {
      name: { value: 'রিনা', confidence: 'clear' },
      phone: { value: phone, confidence: 'check' },
      address: { value: 'Mirpur', confidence: 'clear' },
      district: { value: 'ঢাকা', confidence: 'clear' },
    },
  };
  try {
    const { contextTag } = await (await context.request.get('/api/me/context')).json();
    await page.route('**/api/contacts/voice-drafts', (route) =>
      route.fulfill({ json: draft, headers: { 'x-session-context': contextTag } }),
    );
    const dialog = await openVoiceDialog(page);
    await dialog.getByLabel('Choose a recording').setInputFiles({
      name: 'rinav.ogg',
      mimeType: 'audio/ogg',
      buffer: Buffer.from('OggS'),
    });
    await dialog.getByRole('button', { name: 'Read recording' }).click();

    const fullName = dialog.getByLabel('Full name', { exact: true });
    await expect(fullName).toHaveValue('রিনা');
    await expect(dialog.getByText('Mobile number · Check')).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: 'City' })).toHaveText('ঢাকা');
    const before = await database.pool.query(
      'select id from contacts where store_id=$1 and phone=$2',
      [storeId, phone],
    );
    expect(before.rows).toEqual([]);

    const evidence = 'e2e-artifacts/cus-10';
    await mkdir(evidence, { recursive: true });
    await page.evaluate(async () => document.fonts.ready);
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `${evidence}/voice-review-${width}.png`, fullPage: true });
    }

    await fullName.fill('রিনা আক্তার');
    await dialog.getByRole('button', { name: 'Save contact' }).click();
    await expect(page.getByText('Contact added', { exact: true })).toBeVisible();
    const after = await database.pool.query(
      'select name,district from contacts where store_id=$1 and phone=$2',
      [storeId, phone],
    );
    expect(after.rows).toEqual([{ name: 'রিনা আক্তার', district: 'ঢাকা' }]);
  } finally {
    await database.pool.query('delete from contacts where store_id=$1 and phone=$2', [
      storeId,
      phone,
    ]);
    await database.pool.end();
  }
});
