import { test, expect, type Locator, type Page } from '@playwright/test';

import type { SessionContext } from '@dakly/contracts/sessions';
import { createDatabase } from '@dakly/db/client';

import { privateInput, scrubPage, messageText } from './auth-browser';
import { openPage } from './page-ready';

test.use({ screenshot: 'off' });
test.setTimeout(150_000);
test.use({ actionTimeout: 15000 });
type TeamFixture = {
  storeId: string;
  ownerId: string;
  emailUserId: string;
  ownerEmail: string;
  recipientEmail: string;
  email: string;
  name: string;
  token: string;
};

test('invites a new recipient, changes live access and transfers ownership to that named member', async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const fixture = (JSON.parse(process.env.BROWSER_FIXTURE!) as { team: TeamFixture }).team;
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const recipientContext = await browser.newContext({ baseURL });
  const recipient = await recipientContext.newPage();
  const seen = new Set<string>();
  try {
    await context.addCookies([
      {
        name: 'dakly_session',
        value: fixture.token,
        url: baseURL!,
        httpOnly: true,
        sameSite: 'Lax',
      },
    ]);
    await openPage(page, '/team?tab=roles');
    await page.getByRole('button', { name: 'Create role', exact: true }).click();
    await page.getByLabel('Role name').fill('Team reader');
    await page.getByRole('group', { name: 'Dashboard' }).getByText('View', { exact: true }).click();
    await page.getByRole('group', { name: 'Customers' }).getByText('View', { exact: true }).click();
    await page.getByRole('group', { name: 'Team' }).getByText('View', { exact: true }).click();
    await page.getByRole('button', { name: 'Save role', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Team reader', exact: true })).toBeVisible();
    await pictures(page, 'team-roles');
    await page.getByRole('link', { name: 'Members', exact: true }).click();
    await expect(page.getByRole('table', { name: 'Team members' })).toBeVisible();
    await pictures(page, 'team-members');
    await filterTeamMembers(page);
    await loadLaterTeamRoles(page, database, fixture.storeId);
    await pausedDialog(page);
    await dialogKeyboard(page);
    await invite(page, fixture.recipientEmail, 'Team reader');
    const notice = await messageText(fixture.recipientEmail, /Join your team/, seen);
    const link = notice.match(/http[^\s]+(?=\. This link)/)![0];
    // Before hydration Next rewrites the history entry from the URL it read at start, dropping a
    // fragment set meanwhile. The account check is sent only after hydration.
    const checked = recipient.waitForResponse((response) =>
      response.url().endsWith('/api/me/context'),
    );
    await openPage(recipient, '/invites/accept');
    await checked;
    await recipient.evaluate((url) => location.assign(url), link);
    await expect(
      recipient.getByRole('heading', { name: 'Sign in to Dakly', exact: true }),
    ).toBeVisible();
    expect(await recipient.evaluate(() => location.hash)).toBe('');
    await recipient.getByRole('link', { name: 'Create an account', exact: true }).click();
    await recipient.getByLabel('Full name').fill(fixture.name);
    await privateInput(recipient, 'email', fixture.recipientEmail);
    await privateInput(recipient, 'password', 'Team-browser123');
    await recipient.getByLabel('I agree to the Terms and Privacy documents.').check();
    await recipient.getByRole('button', { name: 'Send verification code' }).click();
    const code = await messageText(fixture.recipientEmail, /\b\d{6}\b/, seen);
    await privateInput(recipient, 'code', code.match(/\b\d{6}\b/)![0]);
    await recipient.getByRole('button', { name: 'Verify email', exact: true }).click();
    await expect(recipient.getByRole('button', { name: 'Accept invitation' })).toBeVisible();
    const account = await database.pool.query('select id from users where email=$1 and name=$2', [
      fixture.recipientEmail,
      fixture.name,
    ]);
    expect(account.rowCount).toBe(1);
    const recipientId = account.rows[0].id as string;
    expect(
      (await database.pool.query('select id from memberships where user_id=$1', [recipientId]))
        .rowCount,
    ).toBe(0);
    await recipient.getByRole('button', { name: 'Accept invitation' }).click();
    await recipient.getByRole('button', { name: 'Open joined shop' }).click();
    await expect(recipient).toHaveURL(`${baseURL}/dashboard`);
    await openPage(recipient, '/team');
    await expect(recipient.getByRole('heading', { name: fixture.name, exact: true })).toBeVisible();
    await expect(
      recipient.getByRole('button', { name: 'Invite member', exact: true }),
    ).toBeHidden();
    const oldContext = (await (
      await recipientContext.request.get('/api/me/context')
    ).json()) as SessionContext;
    await openPage(page, '/team?tab=roles');
    await page.getByRole('button', { name: 'Actions for Team reader' }).click();
    await page.getByRole('menuitem', { name: 'Edit role', exact: true }).click();
    await page.getByRole('group', { name: 'Team' }).getByText('No access', { exact: true }).click();
    await page.getByRole('button', { name: 'Save role', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    const stale = await recipientContext.request.post('/api/members/invites', {
      headers: { Origin: baseURL!, 'X-Session-Context': oldContext.contextTag },
      data: { email: fixture.email, builtInRole: 'admin' },
    });
    expect(stale.status()).toBe(409);
    expect((await stale.json()).error.code).toBe('SESSION_CONTEXT_CHANGED');
    const fresh = (await (
      await recipientContext.request.get('/api/me/context')
    ).json()) as SessionContext;
    expect(fresh.currentStore?.canViewTeam).toBe(false);
    const forbidden = await recipientContext.request.post('/api/members/invites', {
      headers: { Origin: baseURL!, 'X-Session-Context': fresh.contextTag },
      data: { email: fixture.email, builtInRole: 'admin' },
    });
    expect(forbidden.status()).toBe(403);
    await recipient.reload();
    await expect(recipient.getByText('You do not have Team access in this shop.')).toBeVisible();
    await transfer(page, recipient, { fixture, seen });
    const owners = await database.pool.query(
      "select user_id from memberships where store_id=$1 and built_in_role='owner' and status='active'",
      [fixture.storeId],
    );
    expect(owners.rows).toEqual([{ user_id: recipientId }]);
    expect(
      (await database.pool.query('select id from memberships where user_id=$1', [recipientId]))
        .rowCount,
    ).toBe(1);
    await openPage(page, '/team');
    await expect(page.getByRole('heading', { name: fixture.name, exact: true })).toBeVisible();
    await emailInvitation(page, recipient, { fixture, seen });
  } finally {
    await scrubPage(page);
    await scrubPage(recipient);
    await recipientContext.close().catch(() => undefined);
    await database.pool.end();
  }
});

async function invite(page: Page, target: string, role: string) {
  await page.getByRole('button', { name: 'Invite member', exact: true }).click();
  if (target.includes('@')) await page.getByLabel('Invite by').selectOption('email');
  await privateInput(page, target.includes('@') ? 'email' : 'phone', target);
  await page.getByRole('radio', { name: new RegExp(`^${role}(?:$| )`) }).check();
  await page.getByRole('button', { name: 'Send invitation', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}
async function dialogKeyboard(page: Page) {
  await page.setViewportSize({ width: 360, height: 900 });
  const trigger = page.getByRole('button', { name: 'Invite member', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await pictures(page, 'team-invite');
  await page.setViewportSize({ width: 360, height: 900 });
  await dialog.getByRole('button', { name: 'Close dialog' }).focus();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Send invitation' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.setViewportSize({ width: 1280, height: 900 });
}
async function transfer(
  owner: Page,
  recipient: Page,
  { fixture, seen }: { fixture: TeamFixture; seen: Set<string> },
) {
  await openPage(owner, '/team/ownership');
  await owner
    .getByRole('combobox', { name: 'New Owner', exact: true })
    .selectOption({ label: fixture.name });
  await owner.getByRole('button', { name: 'Send ownership code' }).click();
  await expect(owner.getByLabel('Ownership code')).toBeVisible();
  const notice = await messageText(fixture.ownerEmail, /\b\d{6}\b/, seen);
  await privateInput(owner, 'code', notice.match(/\b\d{6}\b/)![0]);
  await owner.getByRole('button', { name: 'Start ownership transfer' }).click();
  await expect(owner.getByRole('heading', { name: 'Pending ownership transfer' })).toBeVisible();
  await expect(owner.getByText(`Transfer to ${fixture.name}`, { exact: false })).toBeVisible();
  await expect(owner.getByText(/Recipient account/)).toHaveCount(0);
  await recipient
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Settings', exact: true })
    .click();
  await recipient.getByRole('link', { name: 'Ownership transfer' }).click();
  await expect(recipient.getByRole('button', { name: 'Send ownership code' })).toBeHidden();
  await recipient.getByRole('button', { name: 'Review acceptance' }).click();
  await openPage(owner, '/team');
  await owner.getByRole('button', { name: 'Invite member', exact: true }).click();
  await privateInput(owner, 'email', 'draft@browser.test');
  const oldDraft = await owner.getByLabel('Email', { exact: true }).elementHandle();
  await recipient.getByRole('button', { name: 'Accept ownership', exact: true }).click();
  await expect(recipient.getByText('No pending ownership transfer.')).toBeVisible();
  await expect(recipient.getByRole('button', { name: 'Send ownership code' })).toBeVisible();
  const changed = owner.waitForResponse(
    (response) => response.url().endsWith('/api/me/context') && response.status() === 200,
  );
  await owner.evaluate(() => window.dispatchEvent(new Event('focus')));
  await changed;
  await expect(owner.getByRole('dialog')).toBeHidden();
  expect(await oldDraft!.evaluate((input) => input.isConnected)).toBe(false);
  await oldDraft?.dispose();
  await owner.getByRole('button', { name: 'Invite member', exact: true }).click();
  await expect(owner.getByLabel('Email', { exact: true })).toHaveValue('');
  await owner.keyboard.press('Escape');
  await pictures(recipient, 'team-ownership');
}
async function emailInvitation(
  owner: Page,
  recipient: Page,
  { fixture, seen }: { fixture: TeamFixture; seen: Set<string> },
) {
  await invite(owner, fixture.email, 'Support agent');
  const notice = await messageText(fixture.email, /Join your team/, seen);
  const link = notice.match(/http[^\s]+(?=\. This link)/)![0];
  await recipient.evaluate((url) => location.assign(url), link);
  await recipient.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(
    recipient.getByRole('region', { name: 'Join your team' }).getByRole('alert'),
  ).toContainText('verified phone or email');
  await recipient.getByRole('button', { name: 'Use another account' }).click();
  await recipient.getByRole('link', { name: 'Email', exact: true }).click();
  await expect(recipient.getByLabel('Email', { exact: true })).toBeVisible();
  await privateInput(recipient, 'identifier', fixture.email);
  await recipient.getByRole('button', { name: 'Get a code' }).click();
  await expect(recipient.getByLabel('Sign-in code')).toBeVisible();
  const code = await messageText(fixture.email, /\b\d{6}\b/, seen);
  await privateInput(recipient, 'code', code.match(/\b\d{6}\b/)![0]);
  await recipient.getByRole('button', { name: 'Verify code', exact: true }).click();
  await recipient.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(recipient.getByText('Invitation accepted.')).toBeVisible();
}
async function choose(trigger: Locator, name: string) {
  await trigger.click();
  await trigger.page().getByRole('option', { name, exact: true }).click();
}

async function filterTeamMembers(page: Page) {
  const role = page.getByLabel('Filter by role');
  const status = page.getByLabel('Filter by status');
  await choose(role, 'Owner');
  const request = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return (
      url.pathname === '/api/members' &&
      url.searchParams.get('builtInRole') === 'owner' &&
      url.searchParams.get('status') === 'active'
    );
  });
  await choose(status, 'Active');
  expect((await request).status()).toBe(200);
  await expect(page).toHaveURL(/role=owner&status=active/);
  await expect(page.getByRole('table', { name: 'Team members' })).toBeVisible();
  await pictures(page, 'team-filters');
  await choose(role, 'All roles');
  await choose(status, 'All statuses');
  await expect(page).toHaveURL(/\/team\?tab=members$/);
}

async function loadLaterTeamRoles(
  page: Page,
  database: ReturnType<typeof createDatabase>,
  storeId: string,
) {
  const roleId = 'ffffffff-ffff-4fff-bfff-fffffffffff0';
  try {
    await database.pool.query(
      "insert into roles(id,store_id,name,permissions) select gen_random_uuid(), $1, 'Paging role ' || number, '{}'::jsonb from generate_series(1,50) as number",
      [storeId],
    );
    await database.pool.query(
      "insert into roles(id,store_id,name,permissions) values($1,$2,'Paging role last','{}'::jsonb)",
      [roleId, storeId],
    );
    await page.reload();
    const role = page.getByLabel('Filter by role');
    await role.click();
    await expect(page.getByRole('option', { name: 'Paging role last' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Load more roles', exact: true }).click();
    await choose(role, 'Paging role last');
    await expect(page).toHaveURL(new RegExp(`role=${roleId}`));
    await expect(page.getByRole('heading', { name: 'No matching members' })).toBeVisible();
  } finally {
    await database.pool.query("delete from roles where store_id=$1 and name like 'Paging role %'", [
      storeId,
    ]);
  }
  await openPage(page, '/team');
}

async function pictures(page: Page, name: string) {
  for (const width of [360, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: `e2e-artifacts/${name}-${width}.png` });
  }
}

async function pausedDialog(page: Page) {
  await page.getByRole('button', { name: 'Invite member', exact: true }).click();
  await privateInput(page, 'email', 'draft@browser.test');
  const originalInput = await page.getByLabel('Email', { exact: true }).elementHandle();
  let release!: () => void;
  let entered!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const requested = new Promise<void>((resolve) => {
    entered = resolve;
  });
  await page.route('**/api/me/context', async (route) => {
    entered();
    await held;
    await route.continue();
  });
  try {
    const verified = page.waitForResponse((response) => response.url().endsWith('/api/me/context'));
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await requested;
    // An unchanged context is checked in the background, so the open dialog stays usable.
    await expect(page.locator('dialog[open]')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toHaveCount(0);
    release();
    // A focus while this check is in flight joins it, so the failing check below must start after it.
    expect((await verified).status()).toBe(200);
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByLabel('Email', { exact: true })).toHaveValue('draft@browser.test');
    expect(
      await originalInput!.evaluate(
        (input) => input === document.querySelector('input[name=email]'),
      ),
    ).toBe(true);
  } finally {
    release();
    await page.unroute('**/api/me/context');
  }
  await page.route('**/api/me/context', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'UNAVAILABLE', message: 'Try again' } }),
    }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Refresh', exact: true })).toBeVisible();
  await page.unroute('**/api/me/context');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByLabel('Email', { exact: true })).toHaveValue('draft@browser.test');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Invite member', exact: true })).toBeFocused();
  await originalInput?.dispose();
}
