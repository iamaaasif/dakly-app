import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect, type Locator, type Page } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve(process.cwd(), '../../docs/design/evidence/dsn-20-post-wizard');

async function capture(
  page: Page,
  name: string,
  { scrollTo, directory = evidence }: { scrollTo?: Locator; directory?: string } = {},
) {
  await mkdir(directory, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(width - 1, height - 1);
    await scrollTo?.scrollIntoViewIfNeeded();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(0);
    await page.screenshot({
      path: resolve(directory, `${name}-${width}.png`),
      animations: 'disabled',
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('writes a caption with AI and queues the post', async ({ page, context, baseURL }) => {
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
    const accounts = await database.pool.query<{ id: string; kind: string }>(
      `insert into channel_connections(id,store_id,kind,external_account_id,display_name,status,token_expires_at) values
         (gen_random_uuid(),$1,'facebook_page','2001001','Urban Trend','active',null),
         (gen_random_uuid(),$1,'facebook_page','2001003','Urban Trend Chattogram','active',null)
       returning id, kind`,
      [storeId],
    );
    expect(accounts.rowCount).toBe(2);
    expect(
      (
        await context.request.post('/api/me/active-store', {
          data: { storeId },
          headers: { Origin: baseURL! },
        })
      ).status(),
    ).toBe(204);
    const { contextTag } = await (await context.request.get('/api/me/context')).json();
    // The real model is not called in tests; the reply carries the context header the app checks.
    await page.route('**/api/content-pieces/generate', (route) =>
      route.fulfill({
        headers: { 'x-session-context': contextTag },
        json: {
          aiRunId: '00000000-0000-4000-8000-000000000001',
          options:
            route.request().postDataJSON().operation === 'revise'
              ? ['Winter kurtis, 15% off. Order now.']
              : ['New winter kurtis are here. 15% off this weekend, cash on delivery.'],
        },
      }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await openPage(page, '/social/posts/new');
    await expect(
      page.getByRole('heading', { name: 'Create a Facebook post', level: 1 }),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What kind of post?' })).toBeVisible();
    await capture(page, 'step-1-post-type');

    await page.getByRole('button', { name: '25%', exact: true }).click();
    await page.getByRole('radio', { name: 'Banglish' }).click();
    await page.getByLabel('Short description').fill('Cotton kurti, all sizes, offer ends Friday');
    await page.getByRole('button', { name: /Write my Post/ }).click();

    await expect(page.getByRole('heading', { name: 'Pick your content' })).toBeVisible();
    const post = page.getByRole('textbox', { name: 'Post text' });
    await expect(post).toHaveValue(/New winter kurtis/);
    await expect(page.getByRole('complementary', { name: 'Live preview' })).toContainText(
      'New winter kurtis',
    );
    await capture(page, 'step-2-content');
    await page.getByLabel('What should Dakly AI change?').fill('make it shorter');
    await page.getByRole('button', { name: 'Send the change' }).click();
    await expect(post).toHaveValue('Winter kurtis, 15% off. Order now.');
    await context.setOffline(true);
    try {
      await expect(page.getByText('You’re offline. Check your internet connection.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Save draft' })).toBeDisabled();
      await expect(post).toHaveValue('Winter kurtis, 15% off. Order now.');
    } finally {
      await context.setOffline(false);
    }
    await expect(page.getByRole('button', { name: 'Save draft' })).toBeEnabled();
    await capture(page, 'step-2-content-changed');
    await page.getByRole('button', { name: /Continue to Picture/ }).click();

    await expect(page.getByRole('heading', { name: 'Make the picture' })).toBeVisible();
    const photo = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 240;
      const context = canvas.getContext('2d')!;
      context.fillStyle = 'darkorange';
      context.fillRect(0, 0, 240, 240);
      return canvas.toDataURL('image/jpeg').split(',')[1]!;
    });
    await page.getByLabel('Photo file').setInputFiles({
      name: 'kurti.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(photo, 'base64'),
    });
    await expect(page.getByRole('button', { name: 'My own photo', pressed: true })).toBeVisible();
    await expect(
      page.getByRole('complementary', { name: 'Live preview' }).locator('img'),
    ).toBeVisible();
    await page.getByRole('button', { name: /Continue to Publish/ }).click();

    await expect(page.getByRole('heading', { name: 'Post it' })).toBeVisible();
    // One Page starts selected; which one follows the order the API lists them in.
    await page.getByLabel('Post to Urban Trend Chattogram').uncheck();
    await page.getByLabel('Post to Urban Trend', { exact: true }).check();
    await expect(page.getByLabel('Post to Urban Trend', { exact: true })).toBeChecked();
    await capture(page, 'step-4-publish-now');
    await page.getByRole('radio', { name: /Choose a time/ }).check();
    const upcoming = page.getByRole('region', { name: 'Next open times' });
    await expect(upcoming.locator('time')).toHaveCount(3);
    await capture(page, 'step-4-next-open-times', {
      scrollTo: upcoming,
      directory: resolve(process.cwd(), 'e2e-artifacts/dsn-20'),
    });
    await page.getByLabel('Schedule date').fill('2027-03-06');
    await page.getByLabel('Schedule time').fill('20:30');
    await capture(page, 'step-4-publish-schedule');
    await page.getByRole('button', { name: 'Schedule post' }).click();
    await expect(page.getByRole('heading', { name: 'Your post is scheduled' })).toBeVisible();
    await expect(page.getByText(/Sat, Mar 6 at 8:30 pm/)).toBeVisible();
    await capture(page, 'result-scheduled');
    const scheduled = await database.pool.query<{
      is_ai_written: boolean;
      status: string;
      brief: unknown;
    }>(
      'select p.is_ai_written, t.status, p.brief from posts p join post_targets t on t.post_id = p.id where p.store_id=$1',
      [storeId],
    );
    expect(scheduled.rows).toEqual([
      {
        is_ai_written: true,
        status: 'scheduled',
        brief: {
          postType: 'winter_sale',
          discountPercent: 25,
          productId: null,
          language: 'banglish',
          description: 'Cotton kurti, all sizes, offer ends Friday',
        },
      },
    ]);
    const media = await database.pool.query<{ purpose: string; status: string }>(
      'select f.purpose, f.status from posts p join files f on f.id = any(p.media_file_ids) where p.store_id=$1',
      [storeId],
    );
    expect(media.rows).toEqual([{ purpose: 'post_media', status: 'ready' }]);

    await page.getByRole('button', { name: 'Create another post' }).click();
    await expect(page.getByRole('heading', { name: 'What kind of post?' })).toBeVisible();
    await page.getByRole('button', { name: /Write my Post/ }).click();
    const written = page.getByRole('textbox', { name: 'Post text' });
    await expect(written).toHaveValue(/New winter kurtis/);
    await written.fill('Posted by a person');
    await page.getByRole('button', { name: /Continue to Picture/ }).click();
    await page.getByRole('button', { name: /Continue to Publish/ }).click();
    await page.getByRole('button', { name: 'Post now' }).click();
    await expect(page.getByRole('heading', { name: 'Your post is on its way' })).toBeVisible();
    await expect(
      page.getByText(
        /^It goes out on Urban Trend.* within a minute\. You can check it in the calendar\.$/,
      ),
    ).toBeVisible();
    await capture(page, 'result-on-its-way');

    // With the writer unavailable the box stays empty, so this draft is the person's own text.
    await page.route('**/api/content-pieces/generate', (route) =>
      route.fulfill({
        status: 502,
        headers: { 'x-session-context': contextTag },
        json: { code: 'CONTENT_INVALID', message: 'Could not write options with those details' },
      }),
    );
    await openPage(page, '/social/posts/new');
    await page.getByRole('button', { name: /Write my Post/ }).click();
    await page.getByRole('textbox', { name: 'Post text' }).fill('Typed by a person');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/social\/posts\?tab=draft$/);
    const drafts = await database.pool.query<{
      is_ai_written: boolean;
      status: string;
      brief: unknown;
    }>(
      "select p.is_ai_written, t.status, p.brief from posts p join post_targets t on t.post_id = p.id where p.store_id=$1 and p.caption='Typed by a person'",
      [storeId],
    );
    expect(drafts.rows).toMatchObject([{ is_ai_written: false, status: 'draft' }]);
    expect(drafts.rows[0]?.brief).toMatchObject({ postType: 'winter_sale', discountPercent: 15 });

    await page.getByRole('link', { name: 'Edit draft: Typed by a person' }).click();
    await page.getByRole('button', { name: /Write my Post/ }).click();
    const caption = page.getByRole('textbox', { name: 'Post text' });
    await expect(caption).toHaveValue('Typed by a person');
    await caption.fill('Changed by a person');
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/social\/posts\?tab=draft$/);
    const edited = await database.pool.query<{ caption: string; status: string; brief: unknown }>(
      "select p.caption, t.status, p.brief from posts p join post_targets t on t.post_id = p.id where p.store_id=$1 and p.caption='Changed by a person'",
      [storeId],
    );
    expect(edited.rows).toMatchObject([{ caption: 'Changed by a person', status: 'draft' }]);
    expect(edited.rows[0]?.brief).toMatchObject({ postType: 'winter_sale' });
  } finally {
    await database.pool.query('delete from post_targets where store_id=$1', [storeId]);
    await database.pool.query('delete from posts where store_id=$1', [storeId]);
    await database.pool.query("delete from files where store_id=$1 and purpose='post_media'", [
      storeId,
    ]);
    await database.pool.query('delete from channel_connections where store_id=$1', [storeId]);
    await database.pool.end();
  }
});
