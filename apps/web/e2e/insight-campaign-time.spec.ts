import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import type { CustomerInsightsResponse } from '@dakly/contracts/customer-insights';
import { createDatabase } from '@dakly/db/client';

import { seedMessengerPage } from './campaign-fixtures';
import { openPage } from './page-ready';

test('uses the best time as an editable campaign draft schedule', async ({
  page,
  context,
  baseURL,
}) => {
  const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = storeIds;
  const pageId = randomUUID();
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  let campaignId: string | undefined;
  try {
    await seedMessengerPage(database.pool, storeId, pageId);
    await context.addCookies([
      { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
    ]);
    expect(
      (
        await context.request.post('/api/me/active-store', {
          data: { storeId },
          headers: { Origin: baseURL! },
        })
      ).status(),
    ).toBe(204);
    const { contextTag } = await (await context.request.get('/api/me/context')).json();
    const earliest = Date.now() + 2 * 60 * 60 * 1000;
    const fridayEvening = new Date(earliest);
    fridayEvening.setUTCHours(14, 0, 0, 0); // 20:00 in Dhaka
    fridayEvening.setUTCDate(
      fridayEvening.getUTCDate() + ((5 - fridayEvening.getUTCDay() + 7) % 7),
    );
    if (fridayEvening.getTime() < earliest)
      fridayEvening.setUTCDate(fridayEvening.getUTCDate() + 7);
    const scheduledFor = fridayEvening.toISOString();
    const data: CustomerInsightsResponse = {
      source: 'all',
      periodStart: '2026-08-31',
      periodEnd: '2026-11-28',
      ordersInPeriod: 240,
      ready: true,
      suggestedCampaignTime: scheduledFor,
      insights: [
        {
          id: randomUUID(),
          kind: 'best_time',
          figures: { kind: 'best_time', topSlots: [{ weekday: 5, hour: 20, orders: 50 }] },
          factText: null,
          tipText: null,
          builtAt: '2026-11-29T01:00:00Z',
        },
      ],
    };
    await page.route('**/api/customer-insights?*', (route) =>
      route.fulfill({ json: data, headers: { 'x-session-context': contextTag } }),
    );
    await openPage(page, '/customers/insights');
    const pickTime = page.getByRole('link', { name: 'Use this time for a campaign' });
    await expect(pickTime).toBeVisible();
    const evidence = 'e2e-artifacts/cus-22-campaign-time';
    await mkdir(evidence, { recursive: true });
    for (const [width, height] of [
      [1440, 900],
      [360, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.screenshot({ path: `${evidence}/insight-time-${width}.png`, fullPage: true });
    }
    await pickTime.click();
    await page.getByRole('button', { name: 'Create Messenger message', exact: true }).click();
    await expect(page.getByLabel('Facebook Page')).toHaveValue(pageId);
    await page.getByLabel('Campaign name').fill('Evening collection');
    const created = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/campaigns',
    );
    await page.getByRole('button', { name: 'Save draft' }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    const campaign = (await response.json()) as CampaignResponse;
    campaignId = campaign.id;
    expect(campaign).toMatchObject({ status: 'draft', scheduledFor });
    await expect(page).toHaveURL(new RegExp(`/campaigns/${campaignId}`));
  } finally {
    if (campaignId)
      await database.pool.query('delete from campaigns where store_id=$1 and id=$2', [
        storeId,
        campaignId,
      ]);
    await database.pool.query('delete from channel_connections where store_id=$1 and id=$2', [
      storeId,
      pageId,
    ]);
    await database.pool.end();
  }
});
