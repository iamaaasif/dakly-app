import { mkdir } from 'node:fs/promises';

import { expect, test } from '@playwright/test';

import type { CustomerInsightsResponse } from '@dakly/contracts/customer-insights';

import { openPage } from './page-ready';

test('opens the campaign builder with an audience from an insight', async ({
  page,
  context,
  baseURL,
}) => {
  const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  const [storeId] = storeIds;
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  const active = await context.request.post('/api/me/active-store', {
    headers: { Origin: baseURL! },
    data: { storeId },
  });
  expect(active.status()).toBe(204);
  const { contextTag } = await (await context.request.get('/api/me/context')).json();
  const headers = { 'x-session-context': contextTag };
  const insightId = '7d0f8a52-4c7e-4b8e-9a51-0e6f3f0b2c11';
  const segmentId = 'c498dc6a-48ec-4a24-8c49-b76574d1d10b';
  const answer: CustomerInsightsResponse = {
    source: 'all',
    periodStart: '2026-08-31',
    periodEnd: '2026-11-28',
    ordersInPeriod: 240,
    ready: true,
    insights: [
      {
        id: insightId,
        kind: 'due_to_reorder',
        figures: { kind: 'due_to_reorder', dueNow: 12, weeks: [] },
        factText: null,
        tipText: null,
        builtAt: '2026-11-29T01:00:00Z',
      },
    ],
  };
  await page.route('**/api/customer-insights?*', (route) =>
    route.fulfill({ json: answer, headers }),
  );
  await page.route(`**/api/customer-insights/${insightId}/campaign-audience`, (route) =>
    route.fulfill({ status: 201, json: { segmentId }, headers }),
  );
  await openPage(page, '/customers/insights');
  const action = page.getByRole('button', { name: 'Prepare a reminder' });
  await expect(action).toBeVisible();

  const evidence = 'e2e-artifacts/cus-22-actions';
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: `${evidence}/insight-campaign-${width}.png`, fullPage: true });
  }
  await action.click();
  await expect(page).toHaveURL(`/campaigns/new?segment=${segmentId}`);
});
