import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Locator, type Page } from '@playwright/test';

import type { CampaignResponse } from '@dakly/contracts/campaigns';
import { createDatabase } from '@dakly/db/client';

import { seedMessengerPage } from './campaign-fixtures';
import { openPage } from './page-ready';

async function captureCampaignList(page: Page, screen = 'list') {
  const evidence = process.env.CAMP4_LIST_SCREENSHOT_DIR;
  if (evidence) await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    if (evidence) await page.screenshot({ path: resolve(evidence, `${screen}-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('finds a campaign, opens its builder and reads a sent campaign summary', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId, otherStoreId] = fixture.storeIds;
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const ids: string[] = [];
  const pageId = randomUUID();
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);

  async function post(path: string, data: unknown) {
    const session = await (await context.request.get('/api/me/context')).json();
    return context.request.post(`/api${path}`, {
      data,
      headers: { Origin: baseURL!, 'X-Session-Context': session.contextTag },
    });
  }

  async function create(name: string) {
    const response = await post('/campaigns', {
      name,
      goal: 'win_back',
      channel: 'messenger',
      channelConnectionId: pageId,
      content: {
        text: 'Come back this week for our Puja collection.',
        imageUrl: null,
        buttons: [],
      },
    });
    expect(response.status()).toBe(201);
    const campaign: CampaignResponse = await response.json();
    ids.push(campaign.id);
    return campaign.id;
  }

  try {
    expect((await post('/me/active-store', { storeId })).status()).toBe(204);
    await seedMessengerPage(database.pool, storeId, pageId);
    const draft = await create('Winter Kurti collection');
    const sent = await create('Puja winback');
    await database.pool.query(
      "update campaigns set status='sent', started_at=now(), finished_at=now() where store_id=$1 and id=$2",
      [storeId, sent],
    );

    await database.pool.query(
      `insert into store_daily_metrics (store_id,day,metric,dimension,value)
        values($1,(now() at time zone 'Asia/Dhaka')::date,'marketing_revenue',$2,342800),
              ($1,(now() at time zone 'Asia/Dhaka')::date,'marketing_orders',$2,12)`,
      [storeId, `campaign:${sent}`],
    );
    await openPage(page, '/campaigns');
    await expect(page.getByRole('link', { name: 'Campaigns', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByRole('link', { name: 'Create campaign' })).toHaveAttribute(
      'href',
      '/campaigns/new',
    );
    await expect(
      page.getByRole('link', { name: 'Winter Kurti collection', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Puja winback', exact: true })).toBeVisible();
    await expect(page.getByRole('columnheader')).toHaveText([
      '',
      'Campaign name',
      'Channel',
      'Status',
      'Date',
      'Last updated by',
      'Sent',
      'Click rate',
      'Open rate',
      'Revenue',
      'Actions',
    ]);
    await expect(page.getByRole('row', { name: /Puja winback/ })).toContainText('Messenger');
    await expect(
      page.getByRole('row', { name: /Puja winback/ }).getByText('-', { exact: true }),
    ).toHaveCount(2);
    await expect(page.getByRole('row', { name: /Puja winback/ })).toContainText('৳3,428');
    await expect(page.getByRole('combobox', { name: 'Channel' })).toBeVisible();
    await captureCampaignList(page);

    const longName = 'W'.repeat(100);
    await create(longName);
    await page.reload();
    await page.setViewportSize({ width: 360, height: 800 });
    await expect(page.getByRole('list', { name: 'Campaigns' })).toBeVisible();
    await expect(page.getByRole('link', { name: longName, exact: true })).toBeVisible();
    const sentCard = page.getByRole('listitem').filter({
      has: page.getByRole('link', { name: 'Puja winback', exact: true }),
    });
    await expect(
      sentCard.getByText('Orders', { exact: true }).locator('xpath=following-sibling::dd'),
    ).toHaveText('12');
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);

    const draftCard = page.getByRole('listitem').filter({
      has: page.getByRole('link', { name: 'Winter Kurti collection', exact: true }),
    });
    await draftCard.getByRole('link', { name: 'Winter Kurti collection', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/campaigns/${draft}$`));
    await expect(page.getByRole('button', { name: 'Save draft' })).toBeVisible();
    await page.getByRole('link', { name: 'Back to campaigns' }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    const search = page.getByLabel('Search campaigns', { exact: true });
    const status = page.getByRole('combobox', { name: 'Status', exact: true });
    const channel = page.getByRole('combobox', { name: 'Channel', exact: true });
    const winter = page.getByRole('link', { name: 'Winter Kurti collection', exact: true });
    const choose = async (select: Locator, option: string) => {
      await select.click();
      await page.getByRole('option', { name: option, exact: true }).click();
    };
    // Typing shows results without Enter, and short text waits.
    await search.fill('Pu');
    await page.waitForTimeout(400);
    expect(new URL(page.url()).searchParams.has('search')).toBe(false);
    await search.fill('Puja');
    await expect(page).toHaveURL(/search=Puja/);
    await expect(winter).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear search' }).click();
    await expect(page).not.toHaveURL(/search=/);
    await expect(winter).toBeVisible();
    await search.fill('Puja');
    await expect(page).toHaveURL(/search=Puja/);
    await choose(status, 'Sent');
    await expect.poll(() => page.url()).toMatch(/status=sent/);
    expect(page.url()).toMatch(/search=Puja/);
    await page.goBack();
    await expect(page).toHaveURL(/search=Puja/);
    await expect(page).not.toHaveURL(/status=/);
    await expect(status).toHaveText('Any status');
    await search.fill('');
    await expect(page).not.toHaveURL(/search=/);
    await page.getByRole('tab', { name: /^Sent/ }).click();
    await expect(page).toHaveURL(/status=sent/);
    await expect(status).toHaveText('Sent');
    await choose(channel, 'Facebook Messenger');
    await expect(page).toHaveURL(/channel=messenger/);
    await page.getByRole('tab', { name: /^All/ }).click();
    await expect(page).not.toHaveURL(/status=/);
    // An old link with a date range opens the list without it, since the screen has no control for it.
    await openPage(page, '/campaigns?createdFrom=2020-01-01&createdThrough=2019-01-01');
    await expect(winter).toBeVisible();
    await search.fill('Puja');
    await expect(page).toHaveURL(/search=Puja/);
    expect(page.url()).not.toMatch(/created/);
    await search.fill('');
    await choose(status, 'Sent');
    await expect(page).toHaveURL(/status=sent/);
    await search.fill('Puja');
    await expect(page).toHaveURL(/search=Puja/);
    const sentRow = page.getByRole('row', { name: /Puja winback/ });
    await expect(sentRow.getByRole('link', { name: 'Puja winback', exact: true })).toBeVisible();
    await expect(winter).toHaveCount(0);
    await sentRow.getByRole('link', { name: 'Puja winback', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/campaigns/${sent}$`));
    await expect(
      page.getByRole('heading', { name: 'Campaign results', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('৳3,428', { exact: true })).toBeVisible();
    await captureCampaignList(page, 'results');
    await expect(page.getByRole('heading', { name: 'Puja winback' })).toBeVisible();
    await expect(page.getByText('Win back customers')).toBeVisible();
    await expect(page.getByText('Come back this week for our Puja collection.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0);

    const otherCampaign = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
    await database.pool.query(
      "insert into campaigns(id,store_id,name,channel,content) values($1,$2,'Sylhet new collection','sms','{}')",
      [otherCampaign, otherStoreId],
    );
    ids.push(otherCampaign);
    await openPage(page, '/campaigns?limit=1');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeEnabled();
    const listStatus = page.getByRole('region', { name: 'Campaign list' }).getByRole('status');
    await page.getByRole('combobox', { name: 'Current shop' }).selectOption(otherStoreId);
    await expect(listStatus).toContainText('This page has no campaigns');
    await expect(page.getByRole('link', { name: 'Sylhet new collection' })).toHaveCount(0);
    await page.getByRole('link', { name: 'First page' }).click();
    await expect(
      page.getByRole('link', { name: 'Sylhet new collection', exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/campaigns\?limit=1$/);
    await expect(page.getByRole('link', { name: 'First page' })).toHaveCount(0);
    await page.getByRole('combobox', { name: 'Current shop' }).selectOption(storeId);
    await expect(page.getByRole('link', { name: longName, exact: true })).toBeVisible();
    await openPage(page, `/campaigns?limit=1&cursor=${otherCampaign}`);
    await expect(listStatus).toContainText('This page has no campaigns');
    await page.getByRole('link', { name: 'First page' }).click();
    await expect(page.getByRole('link', { name: longName, exact: true })).toBeVisible();
    const changed = await database.pool.query(
      "update memberships set built_in_role='support_agent' where store_id=$1 and built_in_role='marketer'",
      [otherStoreId],
    );
    expect(changed.rowCount).toBe(1);
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Previous', exact: true })).toBeEnabled();
    await page.getByRole('combobox', { name: 'Current shop' }).selectOption(otherStoreId);
    await expect(
      page.getByText('You do not have access to this action in the current shop.'),
    ).toBeVisible();
    await expect(page).toHaveURL(/cursor=/);
    await page.getByRole('combobox', { name: 'Current shop' }).selectOption(storeId);
    await page.getByRole('button', { name: 'Previous', exact: true }).click();
    await expect(page.getByRole('link', { name: longName, exact: true })).toBeVisible();
  } finally {
    await database.pool.query(
      'delete from store_daily_metrics where store_id=$1 and dimension=any($2::text[])',
      [storeId, ids.map((id) => `campaign:${id}`)],
    );
    try {
      await database.pool.query(
        "update memberships set built_in_role='marketer' where store_id=$1 and built_in_role='support_agent'",
        [otherStoreId],
      );
      expect((await post('/me/active-store', { storeId })).status()).toBe(204);
      await database.pool.query(
        'delete from campaigns where store_id=any($1::uuid[]) and id=any($2::uuid[])',
        [fixture.storeIds, ids],
      );
    } finally {
      await database.pool.query('delete from channel_connections where store_id=$1 and id=$2', [
        storeId,
        pageId,
      ]);
      await database.pool.end();
    }
  }
});

test('shows an empty state with a create button when the shop has no campaigns', async ({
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
  const session = await (await context.request.get('/api/me/context')).json();
  const response = await context.request.post('/api/me/active-store', {
    data: { storeId: fixture.storeIds[1] },
    headers: { Origin: baseURL!, 'X-Session-Context': session.contextTag },
  });
  expect(response.status()).toBe(204);
  try {
    await openPage(page, '/campaigns');
    await expect(page.getByRole('heading', { name: 'No campaign created yet' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create campaign' })).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Create campaign' }).last()).toHaveAttribute(
      'href',
      '/campaigns/new',
    );
    await expect(page.getByRole('search')).toHaveCount(0);
    await captureCampaignList(page, 'empty');
    await openPage(page, '/campaigns?search=zzzz');
    await expect(page.getByRole('heading', { name: 'No campaigns match' })).toBeVisible();
  } finally {
    // The active shop is saved on the shared session, so later specs would run in the other shop.
    // Switching shops changes the context tag, so read it again.
    const current = await (await context.request.get('/api/me/context')).json();
    const back = await context.request.post('/api/me/active-store', {
      data: { storeId: fixture.storeIds[0] },
      headers: { Origin: baseURL!, 'X-Session-Context': current.contextTag },
    });
    expect(back.status()).toBe(204);
  }
});
