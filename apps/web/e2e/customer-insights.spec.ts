import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import type { CustomerInsightsResponse } from '@dakly/contracts/customer-insights';

test.use({ screenshot: 'off' });

test('shows the insight cards and hides one marked not useful', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const evidence = resolve(process.cwd(), 'e2e-artifacts/cus-22-insights');
  await mkdir(evidence, { recursive: true });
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

  // The nightly build is covered by the API tests; the page is checked against fixed cards.
  const answer: CustomerInsightsResponse = {
    source: 'all',
    periodStart: '2026-08-31',
    periodEnd: '2026-11-28',
    ordersInPeriod: 240,
    kpis: { repeatPurchasePercent: 40, usualGapDays: 21, averageSpendPoisha: 85000 },
    ready: true,
    insights: [
      {
        id: '7d0f8a52-4c7e-4b8e-9a51-0e6f3f0b2c11',
        kind: 'loyalty_steps',
        figures: {
          kind: 'loyalty_steps',
          buyers: 100,
          reachedSecond: 40,
          reachedThird: 20,
          reachedFifth: 5,
        },
        factText: '১০০ জনের মধ্যে ৪০ জন দ্বিতীয়বার কিনেছেন।',
        tipText: 'প্রথমবার কেনার এক সপ্তাহ পরে মেসেজ দিন।',
        builtAt: '2026-11-29T01:00:00Z',
      },
      {
        id: '3a1c9b52-4c7e-4b8e-9a51-0e6f3f0b2c12',
        kind: 'places',
        figures: {
          kind: 'places',
          districts: [
            { district: 'Dhaka', orders: 120, customers: 80, percentRepeat: 35 },
            { district: 'Chattogram', orders: 60, customers: 45, percentRepeat: 22 },
          ],
        },
        factText: null,
        tipText: null,
        builtAt: '2026-11-29T01:00:00Z',
      },
    ],
  };
  await page.route('**/api/customer-insights?*', (route) =>
    route.fulfill({ json: answer, headers: { 'x-session-context': contextTag } }),
  );
  await page.route('**/api/customer-insights/*/hide', (route) =>
    route.fulfill({ status: 204, headers: { 'x-session-context': contextTag } }),
  );

  await page.goto('/customers/insights');
  await expect(page.getByRole('heading', { name: 'Customer insights' })).toBeVisible();
  await expect(page.getByText('240 orders, 31 Aug to 28 Nov 2026.')).toBeVisible();
  await expect(page.getByText('Buy again', { exact: true })).toBeVisible();
  await expect(page.getByText('21 days', { exact: true })).toBeVisible();
  await expect(page.getByText('120 orders · 35% repeat', { exact: true })).toBeVisible();
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({ path: resolve(evidence, `insights-${width}.png`), fullPage: true });
  }
  await page.getByRole('button', { name: 'Not useful' }).first().click();
  await expect(page.getByText('১০০ জনের মধ্যে ৪০ জন দ্বিতীয়বার কিনেছেন।')).toBeHidden();
});
