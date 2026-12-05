import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { test, expect, type Page } from '@playwright/test';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

const evidence = resolve(process.cwd(), '../../docs/design/evidence/soc-6-weekly-plan');

async function capture(page: Page, name: string, directory = evidence) {
  await mkdir(directory, { recursive: true });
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
      path: resolve(directory, `${name}-${width}.png`),
      animations: 'disabled',
      fullPage: true,
    });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test('plans the week and fills the form from one idea', async ({ page, context, baseURL }) => {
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
  expect(
    (
      await context.request.post('/api/me/active-store', {
        data: { storeId: fixture.storeIds[0] },
        headers: { Origin: baseURL! },
      })
    ).status(),
  ).toBe(204);
  const { contextTag } = await (await context.request.get('/api/me/context')).json();
  // The browser fixture uses a deterministic plan in place of the live model.
  const plan = {
    id: '00000000-0000-4000-8000-000000000002',
    aiRunId: '00000000-0000-4000-8000-000000000001',
    approvedAt: null,
    items: [
      {
        day: '2026-11-30',
        kind: 'instagram_caption',
        idea: 'New arrival',
        title: 'Show the new cotton scarves',
        productId: null,
        productName: null,
      },
      {
        day: '2026-12-02',
        kind: 'facebook_post',
        idea: 'Thank you',
        title: 'Thank this week’s buyers',
        productId: null,
        productName: null,
      },
      {
        day: '2026-12-04',
        kind: 'whatsapp',
        idea: 'Sale or offer',
        title: 'Weekend offer reminder',
        productId: null,
        productName: null,
      },
      {
        day: '2026-12-05',
        kind: 'facebook_post',
        idea: 'Festival greeting',
        title: 'Wish customers for the weekend',
        productId: null,
        productName: null,
      },
    ],
  };
  let approved = false;
  const publishedPlan = { ...plan, approvedAt: '2026-11-30T06:00:00Z' };
  await page.route('**/content-pieces/weekly-plan', (route) =>
    route.fulfill({
      headers: { 'x-session-context': contextTag },
      json: plan,
    }),
  );
  await page.route('**/content-pieces/weekly-plan/shared', (route) =>
    route.fulfill({
      headers: { 'x-session-context': contextTag },
      json: { plan: approved ? publishedPlan : null },
    }),
  );
  await page.route(`**/content-pieces/weekly-plan/${plan.id}/approve`, (route) => {
    expect(route.request().method()).toBe('POST');
    approved = true;
    return route.fulfill({ headers: { 'x-session-context': contextTag }, json: publishedPlan });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPage(page, '/content-studio');
  await page.getByRole('button', { name: 'Plan my week' }).click();
  const planned = page.getByRole('list', { name: 'Planned posts' });
  await expect(planned.getByRole('listitem')).toHaveCount(4);
  await capture(page, 'plan');
  await page.getByRole('button', { name: /Write this: Thank this week/ }).click();
  await expect(page.getByLabel(/Anything else Dakly should know/)).toHaveValue(
    'Thank this week’s buyers',
  );
  await page.getByRole('button', { name: 'Approve all' }).click();
  const shared = page.getByRole('list', { name: 'Shared ideas' });
  await expect(shared.getByRole('listitem')).toHaveCount(4);
  await page.reload();
  await expect(shared.getByRole('listitem')).toHaveCount(4);
  await capture(page, 'shared-ideas', resolve(process.cwd(), 'e2e-artifacts/soc-6'));
});
