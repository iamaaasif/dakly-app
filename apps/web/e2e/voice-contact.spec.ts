import { randomInt } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';

import { customerVoiceInputSchema, type CustomerVoiceDraft } from '@dakly/contracts/customer-voice';
import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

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
  await openPage(page, '/contacts');
  // A shop with no contacts shows this button in the header and again in the empty state.
  await page.getByRole('button', { name: 'Add contact', exact: true }).first().click();
  await page.getByRole('button', { name: /Add by voice/ }).click();
  return page.getByRole('dialog', { name: 'Add contact by voice' });
}

async function captureVoiceEvidence(page: Page, name: string, reveal?: Locator) {
  const evidence = 'e2e-artifacts/cus-10';
  await mkdir(evidence, { recursive: true });
  const original = page.viewportSize();
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await reveal?.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${evidence}/${name}-${width}.png` });
  }
  if (original) await page.setViewportSize(original);
}

async function useTestMicrophone(page: Page) {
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
}

test('shows elapsed time while the microphone is recording', async ({ page, context, baseURL }) => {
  await selectStore(context, baseURL!);
  await useTestMicrophone(page);
  const dialog = await openVoiceDialog(page);
  const timer = dialog.getByRole('timer', { name: 'Recording time' });
  await expect(timer).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Record voice' }).click();
  await expect(dialog.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  await expect(timer).toHaveText(/0:0[1-9]/);

  await captureVoiceEvidence(page, 'recording-timer');

  await dialog.getByRole('button', { name: 'Stop recording' }).click();
  await expect(timer).toHaveCount(0);
  await expect(dialog.getByText('Microphone recording')).toBeVisible();
});

test('releases the microphone and reopens file selection after a recording error', async ({
  page,
  context,
  baseURL,
}) => {
  await selectStore(context, baseURL!);
  await useTestMicrophone(page);
  await page.addInitScript(() => {
    const start = MediaRecorder.prototype.start;
    MediaRecorder.prototype.start = function (timeslice?: number) {
      start.call(this, timeslice);
      window.addEventListener(
        'test-recording-error',
        () => {
          this.dispatchEvent(new Event('error'));
          document.body.dataset.microphoneTrackState = this.stream.getAudioTracks()[0]?.readyState;
          if (this.state === 'recording') this.stop();
        },
        { once: true },
      );
    };
  });
  const dialog = await openVoiceDialog(page);
  await dialog.getByRole('button', { name: 'Record voice' }).click();
  await expect(dialog.getByRole('button', { name: 'Stop recording' })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('test-recording-error')));
  await expect(dialog.getByRole('alert')).toHaveText(
    'Recording stopped unexpectedly. Try again or choose a recording.',
  );
  await expect(page.locator('body')).toHaveAttribute('data-microphone-track-state', 'ended');
  await expect(dialog.getByRole('timer')).toHaveCount(0);
  await expect(dialog.getByText('Microphone recording', { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Record voice' })).toBeEnabled();
  await captureVoiceEvidence(page, 'recording-error');
  await dialog.getByLabel('Choose a recording').setInputFiles({
    name: 'retry.ogg',
    mimeType: 'audio/ogg',
    buffer: Buffer.from('OggS'),
  });
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Read recording' })).toBeEnabled();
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
    const attemptIds: string[] = [];
    await page.route('**/api/contacts/voice-drafts', (route) => {
      const body = customerVoiceInputSchema.parse(route.request().postDataJSON());
      expect(body).toMatchObject({
        language: 'bangla',
        contentType: 'audio/ogg',
      });
      attemptIds.push(body.attemptId);
      const result =
        attemptIds.length === 1
          ? draft
          : {
              ...draft,
              transcript: draft.transcript.replace('রিনা', 'রিমা'),
              fields: { ...draft.fields, name: { value: 'রিমা', confidence: 'clear' } },
            };
      return route.fulfill({ json: result, headers: { 'x-session-context': contextTag } });
    });
    const dialog = await openVoiceDialog(page);
    const language = dialog.getByRole('group', { name: 'Recording language' });
    await expect(language.getByRole('button', { name: 'Mixed' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await language.getByRole('button', { name: 'Bangla' }).click();
    await expect(language.getByRole('button', { name: 'Bangla' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await captureVoiceEvidence(page, 'recording-language');
    await dialog.getByLabel('Choose a recording').setInputFiles({
      name: 'rinav.ogg',
      mimeType: 'audio/ogg',
      buffer: Buffer.from('OggS'),
    });
    await dialog.getByRole('button', { name: 'Read recording' }).click();

    const fullName = dialog.getByLabel('Full name', { exact: true });
    await expect(fullName).toHaveValue('রিনা');
    await fullName.fill('Edited before replacing');
    await dialog.getByRole('button', { name: 'Use a different recording' }).click();
    await expect(dialog.getByRole('button', { name: 'Read recording' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Save contact' })).toHaveCount(0);
    await dialog.getByLabel('Choose a recording').setInputFiles({
      name: 'replacement.ogg',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from('OggS replacement'),
    });
    await dialog.getByRole('button', { name: 'Read recording' }).click();
    await expect(fullName).toHaveValue('রিমা');
    expect(attemptIds).toHaveLength(2);
    expect(attemptIds[0]).not.toBe(attemptIds[1]);
    await expect(dialog.getByText('Mobile number · Check')).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: 'City' })).toHaveText('ঢাকা');
    const before = await database.pool.query(
      'select id from contacts where store_id=$1 and phone=$2',
      [storeId, phone],
    );
    expect(before.rows).toEqual([]);

    await page.evaluate(async () => document.fonts.ready);
    await captureVoiceEvidence(
      page,
      'voice-review',
      dialog.getByRole('button', { name: 'Use a different recording' }),
    );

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
