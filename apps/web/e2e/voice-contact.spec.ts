import { randomInt } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import type { CustomerVoiceDraft } from '@dakly/contracts/customer-voice';
import { createDatabase } from '@dakly/db/client';

test('reviews a voice draft and only saves after the contact form is confirmed', async ({
  page,
  context,
  baseURL,
}) => {
  const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = storeIds;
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
    await context.addCookies([
      { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
    ]);
    const active = await context.request.post('/api/me/active-store', {
      headers: { Origin: baseURL! },
      data: { storeId },
    });
    expect(active.status()).toBe(204);
    const { contextTag } = await (await context.request.get('/api/me/context')).json();
    await page.route('**/api/contacts/voice-drafts', (route) =>
      route.fulfill({ json: draft, headers: { 'x-session-context': contextTag } }),
    );
    await page.goto('/contacts');
    await page.getByRole('button', { name: 'Add contact', exact: true }).click();
    await page.getByRole('button', { name: /Add by voice/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Add contact by voice' });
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
