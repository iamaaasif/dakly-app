import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const samplePhoto =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const evidence = resolve(process.cwd(), '../../docs/design/evidence/soc-5-social-hub');

async function capture(page: Page, name: string) {
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(width - 1, height - 1);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(0);
    await page.screenshot({
      path: resolve(evidence, `${name}-${width}.png`),
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('shows accounts, drafts and the reconnect banner', async ({ page, context, baseURL }) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const storeId = fixture.storeIds[0];
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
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
    const { rows } = await database.pool.query<{ user_id: string }>(
      'select user_id from memberships where store_id=$1 limit 1',
      [storeId],
    );
    const userId = rows[0]!.user_id;
    const accounts = await database.pool.query<{ id: string; kind: string }>(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name,status,token_expires_at,follower_count) values
         (gen_random_uuid(),$1,'facebook_page','2001001','Urban Trend','active',null,12400),
         (gen_random_uuid(),$1,'instagram','2001002','@urbantrend.bd','needs_reconnect','2026-11-05T06:00:00Z',2431)
       returning id, kind`,
      [storeId],
    );
    const page_ = accounts.rows.find(({ kind }) => kind === 'facebook_page')!.id;
    const instagram = accounts.rows.find(({ kind }) => kind === 'instagram')!.id;
    const photo = await database.pool.query<{ id: string }>(
      "insert into files(id,store_id,purpose,object_key,content_type,size_bytes,status) values(gen_random_uuid(),$1,'post_media','posts/scarves.jpg','image/jpeg',70,'ready') returning id",
      [storeId],
    );
    const photoIds = [photo.rows[0]!.id];
    for (const [caption, targets, edited, mediaFileIds] of [
      [
        'Mustard silk scarves are back in stock.',
        [page_, instagram],
        '2026-11-06T10:20:00Z',
        photoIds,
      ],
      [
        'Navy or maroon? Our new cotton Panjabi comes in both.',
        [page_],
        '2026-11-05T05:05:00Z',
        [],
      ],
      [null, [page_, instagram], '2026-11-03T15:40:00Z', []],
    ] as const) {
      const post = await database.pool.query<{ id: string }>(
        'insert into posts(id,store_id,caption,created_by_user_id,created_at,updated_at,media_file_ids) values(gen_random_uuid(),$1,$2,$3,$4,$4,$5) returning id',
        [storeId, caption, userId, edited, mediaFileIds],
      );
      for (const target of targets)
        await database.pool.query(
          'insert into post_targets(id,store_id,post_id,channel_connection_id) values(gen_random_uuid(),$1,$2,$3)',
          [storeId, post.rows[0]!.id, target],
        );
    }

    // The storage host is a stand-in in this run, so serve a small picture for the signed link.
    await page.route('**/posts/scarves.jpg*', (route) =>
      route.fulfill({ contentType: 'image/png', body: Buffer.from(samplePhoto, 'base64') }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page, '/social');
    await expect(page.getByRole('heading', { name: 'Social hub', level: 1 })).toBeVisible();
    const channels = page.getByRole('region', { name: 'Connected channels' });
    await expect(channels.getByText('Access expired')).toBeVisible();
    await expect(channels.getByText('Facebook Page · 12,400 followers')).toBeVisible();
    await expect(channels.getByText('Instagram · 2,431 followers')).toBeVisible();
    await expect(page.getByText('Add a caption or photo')).toBeVisible();
    await expect(page.locator('img[src*="posts/scarves.jpg"]')).toBeVisible();
    await channels.getByRole('button', { name: 'Notify me' }).click();
    await expect(channels.getByRole('button', { name: 'We’ll tell you' })).toBeVisible();
    await capture(page, 'hub');

    await page.getByRole('button', { name: 'Connect account' }).click();
    const chooser = page.getByRole('dialog', { name: 'Connect account' });
    await expect(chooser.getByText('Coming soon')).toBeVisible();
    await capture(page, 'connect-account');
    await chooser.getByRole('button', { name: 'Continue' }).click();
    await expect(page.getByRole('button', { name: 'Continue with Facebook' })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await channels.getByRole('button', { name: 'Reconnect' }).click();
    await expect(page.getByRole('dialog', { name: 'Reconnect @urbantrend.bd' })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    await page.getByRole('button', { name: 'Posting schedule' }).click();
    const schedule = page.getByRole('dialog', { name: 'Posting schedule' });
    await expect(schedule.getByText(/posting times a week/)).toBeVisible();
    await schedule.getByRole('button', { name: 'Use recommended times' }).click();
    await expect(schedule.getByRole('status')).toContainText('Standard times');
    await expect(schedule.getByText('14 posting times a week')).toBeVisible();
    await capture(page, 'posting-schedule');
    await schedule.getByRole('button', { name: 'Add a time on Sat' }).click();
    await schedule.getByLabel('New time on Sat').fill('09:15');
    await schedule.getByLabel('New time on Sat').press('Enter');
    await schedule.getByRole('button', { name: 'Save schedule' }).click();
    await expect(page.getByText('Posting schedule saved.')).toBeVisible();

    // Meta rejects a copy that targets an account whose access expired, so copy the Page-only draft.
    await page
      .getByRole('listitem')
      .filter({ hasText: 'Navy or maroon' })
      .getByRole('button', { name: /^Duplicate draft:/ })
      .click();
    await expect(page.getByText('Draft duplicated.')).toBeVisible();
    await page
      .getByRole('button', { name: /^Delete draft:/ })
      .first()
      .click();
    await capture(page, 'delete-draft');
    await page.getByRole('dialog').getByRole('button', { name: 'Delete draft' }).click();
    await expect(page.getByText('Draft deleted.')).toBeVisible();
  } finally {
    await database.pool.query('delete from platform_interests where store_id=$1', [storeId]);
    await database.pool.query('delete from post_targets where store_id=$1', [storeId]);
    await database.pool.query('delete from posts where store_id=$1', [storeId]);
    await database.pool.query('delete from files where store_id=$1', [storeId]);
    await database.pool.query('delete from channel_connections where store_id=$1', [storeId]);
    await database.pool.end();
  }
});
