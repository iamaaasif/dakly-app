import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const sizes = [
  [1920, 1080],
  [1440, 900],
  [1366, 650],
  [1280, 600],
  [1024, 700],
  [768, 900],
  [360, 640],
] as const;

async function overflow(page: Page) {
  return page.evaluate(() => {
    const root = document.scrollingElement!;
    const content = document.getElementById('page-content')!;
    return {
      document: root.scrollHeight - root.clientHeight,
      content: content.scrollHeight - content.clientHeight,
    };
  });
}

test('the inbox never scrolls the page or its content wrapper', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = fixture.storeIds;
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  const dir = resolve('e2e-artifacts/chat-scroll');
  await mkdir(dir, { recursive: true });
  const report: string[] = [];
  try {
    await database.pool.query(
      "update stores set extensions = array['sales', 'chats', 'social_auto_post', 'physical_shop'] where id = $1",
      [storeId],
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
    await context.request.post('/api/me/active-store', {
      headers: { Origin: baseURL! },
      data: { storeId },
    });
    const measure = async (label: string) => {
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await openPage(page, '/chats');
        await expect(page.locator('main')).toBeVisible();
        await expect(
          page.getByRole('heading', { name: /Inbox|Connect your channel/ }).first(),
        ).toBeVisible();
        const found = await overflow(page);
        report.push(
          `${label} ${width}x${height} document=${found.document} content=${found.content}`,
        );
        await page.screenshot({ path: `${dir}/${label}-${width}x${height}.png` });
      }
    };
    await measure('empty');
    const connectionId = randomUUID();
    await database.pool.query(
      `insert into channel_connections (id, store_id, kind, external_account_id, display_name)
       values ($1::uuid, $2, 'facebook_page', $1::text, 'Dhaka Threads')`,
      [connectionId, storeId],
    );
    for (let index = 0; index < 40; index++) {
      const contactId = randomUUID();
      await database.pool.query(
        "insert into contacts (id, store_id, name, source, kind) values ($1, $2, $3, 'messenger', 'chat_only')",
        [contactId, storeId, `Customer ${index}`],
      );
      await database.pool.query(
        `insert into conversations (id, store_id, contact_id, channel_connection_id, channel, status,
           responder, unread_count, last_message_at, last_message_preview, window_expires_at)
         values ($1, $2, $3, $4, 'messenger', 'open', 'ai', 1, now() - make_interval(mins => $5), 'Price koto?', now() + interval '23 hours')`,
        [randomUUID(), storeId, contactId, connectionId, index],
      );
    }
    await measure('inbox');
  } finally {
    await database.pool.query('delete from conversations where store_id = $1', [storeId]);
    await database.pool.query('delete from contacts where store_id = $1', [storeId]);
    await database.pool.query('delete from channel_connections where store_id = $1', [storeId]);
    await database.pool.end();
  }
  expect(report.filter((line) => !/document=0 content=0$/.test(line))).toEqual([]);
});
