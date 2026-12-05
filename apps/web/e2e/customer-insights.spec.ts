import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import type { AutomationResponse } from '@dakly/contracts/automations';
import type { CustomerInsightsResponse } from '@dakly/contracts/customer-insights';
import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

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
      {
        id: '3a1c9b52-4c7e-4b8e-9a51-0e6f3f0b2c15',
        kind: 'first_product_regulars',
        figures: {
          kind: 'first_product_regulars',
          categories: [
            { categoryName: 'Sarees', customers: 20, boughtAgain: 12, percentBoughtAgain: 60 },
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

  await openPage(page, '/customers');
  await page.getByRole('link', { name: 'Customer insights', exact: true }).click();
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
  await page.getByRole('tab', { name: 'Loyalty', exact: true }).click();
  await expect(page).toHaveURL(/\?view=loyalty$/);
  await expect(page.getByRole('heading', { name: 'Loyalty steps' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Places' })).toBeHidden();
  const tabsEvidence = resolve(process.cwd(), 'e2e-artifacts/cus-22-insight-tabs');
  await mkdir(tabsEvidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.getByRole('tab', { name: 'Places', exact: true })).toBeInViewport({
      ratio: 1,
    });
    await page.screenshot({
      path: resolve(tabsEvidence, `loyalty-tab-${width}.png`),
      fullPage: true,
    });
  }
  await page.getByRole('tab', { name: 'Store', exact: true }).click();
  await expect(page).toHaveURL(/\?source=store&view=loyalty$/);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Loyalty', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await page.goBack();
  await expect(page).toHaveURL(/\?view=loyalty$/);
  await expect(page.getByRole('tab', { name: 'Loyalty', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await openPage(page, '/customers/insights');

  const workflowEvidence = resolve(process.cwd(), 'e2e-artifacts/cus-22-loyalty');
  await mkdir(workflowEvidence, { recursive: true });
  const followUp = page.getByRole('link', { name: 'Set up first-order follow-up' });
  await expect(followUp).toBeVisible();
  await page.getByRole('button', { name: 'See details for Loyalty steps' }).click();
  const method = page.getByRole('dialog', { name: 'How Dakly knows' });
  await expect(method.getByText(/bought during the selected period/)).toBeVisible();
  await expect(method.getByText('All', { exact: true })).toBeVisible();
  const methodEvidence = resolve(process.cwd(), 'e2e-artifacts/cus-22-insight-methods');
  await mkdir(methodEvidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({
      path: resolve(methodEvidence, `loyalty-details-${width}.png`),
      animations: 'disabled',
    });
  }
  await method.getByRole('button', { name: 'Close dialog' }).click();
  await expect(method).toBeHidden();
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({
      path: resolve(workflowEvidence, `loyalty-action-${width}.png`),
      fullPage: true,
    });
  }
  await followUp.click();
  const action = page.getByRole('button', { name: 'Use workflow First-order follow-up' });
  await expect(action).toBeVisible();
  await expect(page.getByRole('article').first()).toContainText('First-order follow-up');
  const template = page.getByRole('article').filter({ has: action });
  await expect(template.getByText('Wait 7d')).toBeVisible();
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({
      path: resolve(workflowEvidence, `loyalty-template-${width}.png`),
      fullPage: true,
    });
  }
  const db = createDatabase(process.env.DATABASE_ADMIN_URL!);
  let draft: AutomationResponse | undefined;
  try {
    const created = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/automations',
    );
    await action.click();
    const response = await created;
    expect(response.status()).toBe(201);
    draft = (await response.json()) as AutomationResponse;
    expect(draft).toMatchObject({
      status: 'draft',
      publishedVersionId: null,
      templateKey: 'first_order_follow_up',
      graph: {
        trigger: { key: 'order_placed', filters: [{ field: 'first_order' }] },
        steps: { wait: { kind: 'wait', wait: { until: 'duration', minutes: 10080 } } },
      },
    });
    await expect(page).toHaveURL(new RegExp(`/automations/${draft.id}/canvas$`));
  } finally {
    if (draft) await db.pool.query('delete from automations where id=$1', [draft.id]);
    await db.pool.end();
  }
  await openPage(page, '/customers/insights');
  await page.getByRole('button', { name: 'Not useful' }).first().click();
  await expect(page.getByText('১০০ জনের মধ্যে ৪০ জন দ্বিতীয়বার কিনেছেন।')).toBeHidden();

  await page.getByRole('tab', { name: 'Products', exact: true }).click();
  const productPost = page.getByRole('link', { name: 'Draft a product post' });
  await expect(productPost).toBeVisible();
  const productEvidence = resolve(process.cwd(), 'e2e-artifacts/cus-22-product-promotion');
  await mkdir(productEvidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await productPost.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(productEvidence, `product-action-${width}.png`) });
  }
  await productPost.click();
  await expect(page).toHaveURL(/\/social\/posts\/new\?source=first-product-insight$/);
  await expect(page.getByRole('combobox', { name: 'Post type' })).toHaveText('Announcement');
  await expect(page.getByRole('group', { name: 'How much off?' })).toBeHidden();
});
