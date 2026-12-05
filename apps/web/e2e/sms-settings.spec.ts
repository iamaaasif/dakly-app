import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve('e2e-artifacts/sms-release');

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
    // A toast from an earlier save would cover the page; the rules card sits below the fold.
    await page.evaluate(() =>
      document.querySelectorAll<HTMLElement>('[aria-label="Dismiss"]').forEach((b) => b.click()),
    );
    await page.screenshot({
      path: resolve(directory, `${name}-${width}x${height}.png`),
      fullPage: true,
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('keeps saved SMS sender details while release controls are unavailable', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const storeId = fixture.storeIds[0];
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const senderId = randomUUID();
  try {
    await database.pool.query(
      "insert into sms_sender_ids (id, store_id, sender_name, status, decided_at) values ($1, $2, 'Dhaka Wear', 'approved', now())",
      [senderId, storeId],
    );
    await context.addCookies([
      {
        name: 'dakly_session',
        value: fixture.token,
        url: baseURL!,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page, '/settings?tab=sms');
    await expect(page.getByRole('heading', { name: 'SMS settings', level: 2 })).toBeVisible();
    await expect(page.getByText('Coming soon', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: /request a sender name|send test SMS/i }),
    ).toHaveCount(0);
    await capture(page, 'coming-soon');

    const { contextTag } = await (await context.request.get('/api/me/context')).json();
    const response = await context.request.get('/api/sms-sender-ids', {
      headers: { Origin: baseURL!, 'X-Session-Context': contextTag },
    });
    expect(response.ok()).toBe(true);
    expect((await response.json()).items).toEqual([
      expect.objectContaining({ id: senderId, senderName: 'Dhaka Wear', status: 'approved' }),
    ]);
  } finally {
    await database.pool.query('delete from sms_sender_ids where id=$1', [senderId]);
    await database.pool.end();
  }
});

test('keeps SMS credits hidden and saves WhatsApp sending rules', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const storeId = fixture.storeIds[0];
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const ledgerId = randomUUID();
  try {
    await database.pool.query(
      "insert into wallet_ledger(id,store_id,wallet,revision,kind,quantity_delta,balance_quantity_after,idempotency_key,actor_type) values($1::uuid,$2,'sms_credits',1,'top_up',12400,12400,$1::text,'system')",
      [ledgerId, storeId],
    );
    await context.addCookies([
      {
        name: 'dakly_session',
        value: fixture.token,
        url: baseURL!,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page, '/settings?tab=sms');
    await expect(page.getByText('12,400 SMS')).toHaveCount(0);
    await openPage(page, '/settings?tab=whatsapp');
    await expect(page.getByRole('heading', { name: 'Sending rules', level: 2 })).toBeVisible();
    await expect(page.getByLabel('Pause from')).toHaveValue('21:00');
    await expect(page.getByLabel('Start again at')).toHaveValue('09:00');
    await expect(page.getByLabel('Most messages per day')).toHaveValue('1000');
    await capture(page, 'rules-default');

    await page.getByLabel('Most messages per day').fill('1500');
    await page.getByLabel('Most messages per day').blur();
    await expect(page.getByText('Sending rules saved.', { exact: true })).toBeVisible();
    await page.getByRole('switch', { name: 'Don’t send at night' }).click();
    await expect(page.getByLabel('Pause from')).toBeHidden();
    await page.reload();
    await expect(page.getByRole('switch', { name: 'Don’t send at night' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await expect(page.getByLabel('Most messages per day')).toHaveValue('1500');
    await capture(page, 'rules-night-pause-off');

    await page.getByRole('switch', { name: 'Don’t send at night' }).click();
    await page.getByLabel('Pause from').fill('18:30');
    await page.getByLabel('Pause from').blur();
    await expect(
      page.getByText('Choose a time on the hour from 8:00 pm to 10:00 pm.'),
    ).toBeVisible();
    await capture(page, 'rules-time-error');
  } finally {
    await database.pool.query('delete from wallet_ledger where id=$1', [ledgerId]);
    await database.pool.query(`update stores set settings = settings - 'sending' where id=$1`, [
      storeId,
    ]);
    await database.pool.end();
  }
});
