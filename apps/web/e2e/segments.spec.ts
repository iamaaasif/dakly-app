import { randomInt, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('creates a segment with one tag condition and sees its count', async ({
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
  const tag = `browser-${randomInt(100000, 999999)}`;
  const contactIds = [randomUUID(), randomUUID()];
  try {
    for (const [index, id] of contactIds.entries())
      await database.pool.query(
        "insert into contacts(id,store_id,name,phone,source,kind,tags) values($1,$2,$3,$4,'manual','customer',$5)",
        [
          id,
          storeId,
          `Segment ${index}`,
          `016${randomInt(10000000, 99999999)}`,
          index ? [] : [tag],
        ],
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
    await openPage(page, '/segments');
    await page.getByRole('link', { name: 'Add Segment' }).first().click();
    await page.getByLabel('Segment name').fill(`Tagged ${tag}`);
    await page.getByRole('group', { name: 'Group 1, condition 1' }).getByLabel('Value').fill(tag);
    await expect(
      page.getByText('Estimated contacts').locator('xpath=following-sibling::p'),
    ).toHaveText('1');
    await page.setViewportSize({ width: 360, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.getByRole('button', { name: 'Save segment' }).click();
    await expect(page).toHaveURL(`${baseURL}/segments`);
    const name = `Tagged ${tag}`;
    await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: name })).toContainText('1 contact');
    await page.getByRole('button', { name: `More actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete segment' }).click();
    await expect(page.getByRole('link', { name, exact: true })).toBeHidden();
  } finally {
    await database.pool.query("delete from segments where store_id=$1 and name like 'Tagged %'", [
      storeId,
    ]);
    await database.pool.query(
      "delete from outbox_events where store_id=$1 and type='segment.saved'",
      [storeId],
    );
    await database.pool.query('delete from contacts where id=any($1::uuid[])', [contactIds]);
    await database.pool.end();
  }
});

test('writes segment rules from a sentence and leaves them to check', async ({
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
  expect(
    (
      await context.request.post('/api/me/active-store', {
        data: { storeId: fixture.storeIds[0] },
        headers: { Origin: baseURL! },
      })
    ).status(),
  ).toBe(204);
  const { contextTag } = await (await context.request.get('/api/me/context')).json();
  // The model is not called here; the API side is covered by its own tests.
  await page.route('**/api/segments/suggest-rules', async (route) => {
    await new Promise((release) => setTimeout(release, 700));
    await route.fulfill({
      json: {
        rules: {
          match: 'all',
          conditions: [
            { field: 'district', operator: 'is_any_of', values: ['Dhaka'] },
            { field: 'total_spent', operator: 'at_least', amountPoisha: 500_000 },
          ],
        },
        unusedParts: ['নীল রং পছন্দ'],
      },
      headers: { 'x-session-context': contextTag },
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page, '/segments');
  await page.getByRole('link', { name: 'Add Segment' }).first().click();
  const evidence = process.env.CUS13_EVIDENCE;
  if (evidence) await mkdir(evidence, { recursive: true });
  const box = page.getByLabel('Describe the customers in your own words');
  await box.fill('ঢাকার যারা ৫০০০ টাকার বেশি কিনেছে, নীল রং পছন্দ করে');
  await box.press('Enter');
  await expect(page.getByRole('button', { name: 'Writing rules...' })).toBeVisible();
  if (evidence) await page.screenshot({ path: resolve(evidence, 'rules-writing-1440x900.png') });
  await expect(page.getByText(/Rules written/)).toBeVisible();
  await expect(
    page.getByRole('group', { name: 'Group 1, condition 1' }).getByLabel('Value'),
  ).toHaveValue('Dhaka');
  for (const [width, height] of [
    [1440, 900],
    [360, 900],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    if (evidence)
      await page.screenshot({ path: resolve(evidence, `rules-written-${width}x${height}.png`) });
  }
});
