import { randomInt, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('shows a Messenger STOP on the profile marketing tab without a switch', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const [shop] = fixture.storeIds;
  const contactId = randomUUID();
  const evidence =
    process.env.CUS_STOP_EVIDENCE ?? resolve(process.cwd(), 'e2e-artifacts/cus-stop-opt-out');
  try {
    await database.pool.query(
      `insert into contacts(id,store_id,name,phone,source,kind) values ($2,$1,'রহিমা আক্তার',$3,'manual','customer')`,
      [shop, contactId, `017${randomInt(10000000, 99999999)}`],
    );
    await database.pool.query(
      `insert into consents(id,store_id,contact_id,channel,status,source,evidence,captured_at)
       values (gen_random_uuid(),$1,$2,'whatsapp','granted','checkout','checkout box','2026-11-20T06:00:00Z'),
              (gen_random_uuid(),$1,$2,'messenger','withdrawn','stop_keyword','stop','2026-11-28T09:30:00Z')`,
      [shop, contactId],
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
    const selected = await context.request.post('/api/me/active-store', {
      headers: { Origin: baseURL! },
      data: { storeId: shop },
    });
    expect(selected.status()).toBe(204);

    await openPage(page, `/customers/${contactId}?tab=marketing`);
    await expect(page.getByText('Unsubscribed')).toBeVisible();
    await expect(page.getByText(/by replying STOP/)).toBeVisible();
    await expect(page.locator('#marketing-messenger')).toHaveText('Messenger');
    await expect(page.locator('#marketing-instagram')).toHaveCount(0);
    // Staff can switch WhatsApp, not Messenger.
    await expect(page.getByRole('switch', { name: 'Messenger' })).toBeDisabled();
    await expect(page.getByRole('switch', { name: 'WhatsApp' })).toBeEnabled();

    await page.evaluate(async () => document.fonts.ready);
    await mkdir(evidence, { recursive: true });
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await page.screenshot({ path: resolve(evidence, `profile-marketing-${width}.png`) });
    }
  } finally {
    await database.pool.query('delete from consents where store_id=$1 and contact_id=$2', [
      shop,
      contactId,
    ]);
    await database.pool.query('delete from contacts where store_id=$1 and id=$2', [
      shop,
      contactId,
    ]);
    await database.pool.end();
  }
});
