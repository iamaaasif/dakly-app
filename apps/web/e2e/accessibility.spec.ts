import { randomUUID } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

const viewports = [
  { width: 1440, height: 900 },
  { width: 360, height: 800 },
];
const wcag = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function scan(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(wcag).analyze();
  return violations.map(({ id, impact, nodes }) => ({
    id,
    impact,
    targets: nodes.map(({ target }) => target),
  }));
}

async function scanConnectedInbox(page: Page, storeId: string) {
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const connectionId = randomUUID();
  try {
    await database.pool.query(
      `insert into channel_connections (id, store_id, kind, external_account_id, display_name)
       values ($1::uuid, $2, 'facebook_page', $1::text, 'Accessibility fixture')`,
      [connectionId, storeId],
    );
    await openPage(page, '/chats');
    await expect(page.getByRole('region', { name: 'Chat list' })).toBeVisible();
    await expect(page.getByText('No chats here yet.', { exact: true })).toBeVisible();
    return await scan(page);
  } finally {
    try {
      await database.pool.query('delete from channel_connections where id = $1 and store_id = $2', [
        connectionId,
        storeId,
      ]);
    } finally {
      await database.pool.end();
    }
  }
}

async function verifyAccountMenu(page: Page) {
  const accountMenu = page.getByRole('button', { name: 'Account menu' });
  await expect(accountMenu).toHaveText('রি');
  await expect(accountMenu).toHaveAccessibleName('রি Account menu');
  await accountMenu.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Profile', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
}

test.use({ deviceScaleFactor: 1 });

for (const viewport of viewports) {
  test.describe(`${viewport.width}px accessibility`, () => {
    test.use({ viewport });

    test('sign-in form', async ({ page }, info) => {
      await openPage(page, '/sign-in');
      await expect(
        page.getByRole('heading', { name: 'Sign in to Dakly', exact: true }),
      ).toBeVisible();
      const violations = await scan(page);
      await info.attach('accessibility', {
        body: JSON.stringify(violations),
        contentType: 'application/json',
      });
      expect(violations).toEqual([]);
    });

    test('inbox and AI agent', async ({ page, context, baseURL }, info) => {
      const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
        token: string;
        storeIds: [string, string];
      };
      await context.addCookies([
        {
          name: 'dakly_session',
          value: fixture.token,
          url: baseURL!,
          httpOnly: true,
          sameSite: 'Lax',
        },
      ]);
      const current = await context.request.post('/api/me/active-store', {
        headers: { Origin: baseURL! },
        data: { storeId: fixture.storeIds[0] },
      });
      expect(current.status()).toBe(204);

      await openPage(page, '/chats');
      await expect(page.getByRole('region', { name: 'Connect your channel' })).toBeVisible();
      const inbox = await scan(page);
      const connectedInbox = await scanConnectedInbox(page, fixture.storeIds[0]);
      await openPage(page, '/ai-agent');
      await page.getByRole('tab', { name: 'Settings' }).click();
      await expect(page.getByRole('switch', { name: /AI auto-reply/ })).toBeVisible();
      const agent = await scan(page);
      const violations = { inbox, connectedInbox, agent };
      await info.attach('accessibility', {
        body: JSON.stringify(violations),
        contentType: 'application/json',
      });
      expect(violations).toEqual({ inbox: [], connectedInbox: [], agent: [] });
      await verifyAccountMenu(page);
    });
  });
}
