import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ deviceScaleFactor: 1 });

async function capture(page: Page, screen: string) {
  const directory = resolve('e2e-artifacts/release-sms');
  await mkdir(directory, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({
      path: resolve(directory, `${screen}-${width}.png`),
      animations: 'disabled',
      fullPage: true,
    });
  }
}

test('shows SMS as unavailable across the shop', async ({ page, context, baseURL }) => {
  const {
    token,
    storeIds: [storeId],
    team,
  } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: string[];
    team: { token: string };
  };
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);

  await openPage(page, '/campaigns/new');
  await expect(page.getByRole('button', { name: 'Create SMS', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Create WhatsApp message' })).toBeEnabled();
  await capture(page, 'campaign-channels');

  await openPage(page, '/integrations');
  const sender = page.getByRole('region', { name: 'SMS sender' });
  await expect(sender.getByText('Coming soon', { exact: true })).toBeVisible();
  await expect(sender.getByRole('button')).toHaveCount(0);
  await expect(sender.getByRole('link')).toHaveCount(0);
  await capture(page, 'integrations');

  await openPage(page, '/settings?tab=sms');
  await expect(page.getByRole('heading', { name: 'SMS settings' })).toBeVisible();
  await expect(page.getByRole('button', { name: /request a sender|send test SMS/i })).toHaveCount(
    0,
  );
  await expect(page.getByText('Most SMS per day')).toHaveCount(0);
  await capture(page, 'sms-settings');

  const contactId = randomUUID();
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  try {
    await database.pool.query(
      "insert into contacts(id,store_id,name,phone,source,kind) values($1,$2,'Mitu Akter','01700000012','manual','customer')",
      [contactId, storeId],
    );
    await database.pool.query(
      "insert into due_entries(id,store_id,contact_id,kind,amount_poisha,occurred_at) values(gen_random_uuid(),$1,$2,'baki',185000,now()-interval '42 days')",
      [storeId, contactId],
    );
    await openPage(page, '/due-book');
    await expect(page.getByText('SMS reminders are coming soon.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Collect from Mitu Akter' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Remind/ })).toHaveCount(0);
    await capture(page, 'due-book');
  } finally {
    await database.pool.query('delete from due_entries where store_id=$1 and contact_id=$2', [
      storeId,
      contactId,
    ]);
    await database.pool.query('delete from contacts where store_id=$1 and id=$2', [
      storeId,
      contactId,
    ]);
    await database.pool.end();
  }

  const periodEnd = new Date(Date.now() + 86400000).toISOString();
  await page.route('**/api/billing/usage', (route) =>
    route.fulfill({
      json: {
        periodStart: new Date().toISOString(),
        periodEnd,
        breakdown: [{ type: 'chat_reply', used: 70 }],
        aiCredits: {
          fromPlan: 30,
          total: 30,
          purchased: 0,
          planAllowance: 100,
          planResetsAt: periodEnd,
        },
      },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    }),
  );
  await openPage(page, '/billing/usage');
  await expect(page.getByRole('heading', { name: 'This billing period' })).toBeVisible();
  await expect(page.getByText('SMS balance')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Messaging', exact: true })).toBeVisible();
  await capture(page, 'billing-usage');

  await openPage(page, '/settings?tab=notifications');
  await expect(page.getByRole('checkbox', { name: /^SMS/ })).toHaveCount(0);
  await expect(
    page.getByRole('checkbox', { name: /Push on this phone or computer/ }),
  ).toBeVisible();
  await capture(page, 'notification-settings');

  await context.addCookies([
    { name: 'dakly_session', value: team.token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  await openPage(page, '/team');
  await page.getByRole('button', { name: 'Invite member', exact: true }).click();
  const invite = page.getByRole('dialog');
  await expect(invite.getByRole('option', { name: /Mobile number.*Coming soon/ })).toHaveJSProperty(
    'disabled',
    true,
  );
  await expect(invite.getByLabel('Invite by')).toHaveValue('email');
  await expect(invite.getByLabel('Email', { exact: true })).toBeVisible();
  await capture(page, 'team-invitation');
});

test('opens historical SMS drafts without editing or duplicating them', async ({
  page,
  context,
  baseURL,
}) => {
  const {
    token,
    storeIds: [storeId],
  } = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string; storeIds: string[] };
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  const db = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const id = randomUUID();
  const name = 'Archived SMS draft';
  try {
    await db.pool.query(
      "insert into campaigns (id, store_id, name, channel, content, status) values ($1,$2,$3,'sms',$4,'draft')",
      [id, storeId, name, { text: 'Come back this week.' }],
    );
    await openPage(page, '/campaigns');
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await expect(page.getByRole('menuitem', { name: 'Duplicate' })).toBeDisabled();
    await capture(page, 'campaign-list');
    await page.keyboard.press('Escape');
    await page
      .getByRole('link', { name: `Open ${name}` })
      .first()
      .click();
    await expect(page.getByText('SMS campaigns are coming soon.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save draft' })).toHaveCount(0);
    await capture(page, 'campaign-draft');
  } finally {
    await db.pool.query('delete from campaigns where id=$1 and store_id=$2', [id, storeId]);
    await db.pool.end();
  }
});

test('keeps SMS steps out of workflow editing and sign-up on email', async ({
  page,
  context,
  baseURL,
}) => {
  const { token } = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  const { contextTag } = await (await context.request.get('/api/me/context')).json();
  const created = await context.request.post('/api/automations', {
    headers: { Origin: baseURL!, 'X-Session-Context': contextTag },
    data: { name: 'Release channel evidence', templateKey: 'cod_order_confirmation' },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const db = createDatabase(process.env.DATABASE_ADMIN_URL!);
  try {
    await openPage(page, `/automations/${id}/canvas`);
    const palette = page.getByRole('complementary', { name: 'Add a step' });
    await expect(palette.getByRole('button', { name: /SMS.*Coming soon/ })).toBeDisabled();
    await expect(palette.getByRole('button', { name: 'Messenger' })).toBeEnabled();
    await capture(page, 'workflow-palette');
  } finally {
    await db.pool.query('delete from automations where id=$1', [id]);
    await db.pool.end();
  }

  await context.clearCookies({ name: 'dakly_session' });
  await openPage(page, '/sign-up');
  await expect(page.getByRole('heading', { name: 'Create your free account' })).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Mobile number', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Sign-up codes go to email. SMS is coming soon.')).toBeVisible();
  await capture(page, 'sign-up');

  await openPage(page, '/security/recovery');
  await expect(page.getByText(/Mobile codes are coming soon/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send mobile code' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Send verified email code' })).toBeEnabled();
  await capture(page, 'account-recovery');

  await openPage(page, `/invites/accept#token=${'a'.repeat(64)}`);
  await expect(page.getByText('SMS codes are coming soon.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Get a code by SMS' })).toHaveCount(0);
  await capture(page, 'invitation-sign-in');
  await page.getByRole('link', { name: 'Email', exact: true }).click();
  await expect(page.getByRole('button', { name: /Get a code by email/ })).toBeVisible();
});
