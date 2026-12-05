import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import { createDatabase } from '@dakly/db/client';

import { seedMessengerPage, seedMessengerRecipient } from './campaign-fixtures';
import { openPage } from './page-ready';

async function capture(page: Page, screen: string, fullPage = false) {
  const evidence = process.env.CAMP4_SCREENSHOT_DIR;
  if (evidence) await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    if (evidence)
      await page.screenshot({ path: resolve(evidence, `${screen}-${width}.png`), fullPage });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('suggests a send time from past receipts, approves, and confirms', async ({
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
  const pageId = randomUUID();
  const historyId = randomUUID();
  const contactIds: string[] = [];
  const segmentIds: string[] = [];
  let campaignId: string | undefined;
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  async function post(path: string, data?: unknown) {
    const session = await (await context.request.get('/api/me/context')).json();
    return context.request.post(`/api${path}`, {
      data,
      headers: { Origin: baseURL!, 'X-Session-Context': session.contextTag },
    });
  }
  try {
    expect((await post('/me/active-store', { storeId })).status()).toBe(204);
    await seedMessengerPage(database.pool, storeId, pageId);
    // Thirty-two delivered messages from an earlier campaign are enough history for a suggestion.
    await database.pool.query(
      "insert into campaigns(id,store_id,name,channel,channel_connection_id,content,status,started_at) values($1,$2,'Earlier sale','messenger',$3,'{}','sent',now() - interval '10 days')",
      [historyId, storeId, pageId],
    );
    for (let index = 0; index < 32; index++) {
      const contactId = randomUUID();
      contactIds.push(contactId);
      await database.pool.query(
        "insert into contacts(id,store_id,name,source,kind) values($1,$2,$3,'manual','customer')",
        [contactId, storeId, `History customer ${index + 1}`],
      );
      await database.pool.query(
        "insert into campaign_recipients(id,store_id,campaign_id,contact_id,status,delivered_at) values(gen_random_uuid(),$1,$2,$3,'sent',now() - interval '7 days' + interval '3 hours')",
        [storeId, historyId, contactId],
      );
    }
    const segment = await post('/segments', {
      name: 'Schedule test customers',
      rules: {
        match: 'all',
        conditions: [{ field: 'district', operator: 'is_any_of', values: ['Rajshahi'] }],
      },
    });
    expect(segment.status()).toBe(201);
    segmentIds.push((await segment.json()).id);
    const phoneBase = 1_600_000_000 + Math.floor(Math.random() * 90_000_000);
    for (let index = 0; index < 3; index++) {
      const contactId = randomUUID();
      contactIds.push(contactId);
      await database.pool.query(
        "insert into contacts(id,store_id,name,phone,source,kind,district) values($1,$2,$3,$4,'manual','customer','Rajshahi')",
        [contactId, storeId, `Schedule customer ${index + 1}`, `0${phoneBase + index}`],
      );
      await seedMessengerRecipient(database.pool, { storeId, pageId, contactId, consented: true });
    }
    const created = await post('/campaigns', {
      name: 'Eid offer',
      goal: 'new_collection',
      channel: 'messenger',
      channelConnectionId: pageId,
      content: {
        text: 'Eid offer: new collection is in. Order today.',
        imageUrl: null,
        buttons: [],
      },
      includeSegmentIds: segmentIds,
    });
    expect(created.status()).toBe(201);
    campaignId = ((await created.json()) as CampaignResponse).id;

    await openPage(page, `/campaigns/${campaignId}?step=schedule`);
    await expect(page.getByRole('heading', { name: 'When should it go out?' })).toBeVisible();
    const recommended = page.getByRole('radio', { name: /Recommended time/ });
    await expect(recommended).toBeVisible();
    await expect(page.getByText('Suggested', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Date', { exact: true })).toHaveCount(0);
    await capture(page, 'schedule-recommended');
    await page.getByRole('radio', { name: /Schedule for later/ }).check();
    await expect(page.getByLabel('Date', { exact: true })).toBeVisible();
    await capture(page, 'schedule-later');
    await recommended.check();
    await expect(page.getByLabel('Date', { exact: true })).toHaveCount(0);

    await page.getByRole('button', { name: 'Approve and launch' }).click();
    const dialog = page.getByRole('dialog', { name: 'Approve this campaign?' });
    await expect(dialog).toContainText('will go out on Facebook Messenger');
    await expect(dialog.getByRole('region', { name: 'SMS cost check' })).toHaveCount(0);
    await capture(page, 'approve-dialog');
    await dialog.getByRole('checkbox').check();
    await dialog.getByRole('button', { name: 'Approve and schedule' }).click();
    await expect(page).toHaveURL(new RegExp(`/campaigns/${campaignId}/approved$`));
    await expect(page.getByRole('heading', { name: 'Your campaign is scheduled' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByRole('status')).toContainText(
      '3 customers will get it on Facebook Messenger',
    );
    await capture(page, 'scheduled');
    await page.getByRole('link', { name: 'View campaigns' }).click();
    await expect(page).toHaveURL(/\/campaigns$/);
  } finally {
    if (campaignId) await post(`/campaigns/${campaignId}/cancel`);
    await database.pool.query('delete from campaigns where store_id=$1 and id=any($2::uuid[])', [
      storeId,
      [historyId, ...(campaignId ? [campaignId] : [])],
    ]);
    await database.pool.query(
      'delete from consents where store_id=$1 and contact_id=any($2::uuid[])',
      [storeId, contactIds],
    );
    await database.pool.query(
      'delete from conversations where store_id=$1 and channel_connection_id=$2',
      [storeId, pageId],
    );
    await database.pool.query('delete from contacts where store_id=$1 and id=any($2::uuid[])', [
      storeId,
      contactIds,
    ]);
    await database.pool.query('delete from segments where store_id=$1 and id=any($2::uuid[])', [
      storeId,
      segmentIds,
    ]);
    await database.pool.query('delete from channel_connections where store_id=$1 and id=$2', [
      storeId,
      pageId,
    ]);
    await database.pool.end();
  }
});
