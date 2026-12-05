import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import type {
  AnalyticsAiAgentResponse,
  AnalyticsAiVersionsResponse,
} from '@dakly/contracts/analytics';

import { openPage } from './page-ready';

test.use({ deviceScaleFactor: 1 });

test('shows the prompt version outcome report at desktop and phone widths', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([
    {
      name: 'dakly_session',
      value: fixture.token,
      url: baseURL!,
      httpOnly: true,
      sameSite: 'Lax',
    },
  ]);
  const report: AnalyticsAiVersionsResponse = {
    asOf: '2026-12-03T00:00:00Z',
    timeZone: 'Asia/Dhaka',
    current: { from: '2026-11-04', through: '2026-12-03' },
    versions: [
      {
        promptVersion: 'chat-reply.v23',
        model: 'sample-model',
        chats: 12,
        replies: 20,
        ordersWon: 3,
        handedOver: 2,
        thumbsDownReplies: 1,
        ordersWonPercent: 25,
        handoverPercent: 16.7,
        thumbsDownPercent: 5,
        averageReplyMs: 320,
        averageToolRounds: 1.5,
        costPerChatPoisha: '245',
      },
    ],
  };
  const summary: AnalyticsAiAgentResponse = {
    asOf: report.asOf,
    timeZone: report.timeZone,
    current: report.current,
    previous: { from: '2026-10-05', through: '2026-11-03' },
    chats: { current: 12, previous: 8 },
    resolved: { current: 10, previous: 6 },
    resolutionPercent: { current: 83.3, previous: 75 },
    answeredByPerson: { current: 2, previous: 2 },
    handedOver: { current: 2, previous: 2 },
    stillOpen: 0,
    handoverReasons: [{ reason: 'asked_for_person', chats: 2 }],
    orders: { current: 3, previous: 1 },
    sales: { currentPoisha: '225000', previousPoisha: '75000' },
    cost: { currentPoisha: '2940', previousPoisha: '1600' },
  };
  await page.route('**/api/analytics/ai-agent?period=30', async (route) => {
    await route.fulfill({
      json: summary,
      headers: { 'x-session-context': route.request().headers()['x-session-context']! },
    });
  });
  await page.route('**/api/analytics/ai-agent/versions?period=30', async (route) => {
    await route.fulfill({
      json: report,
      headers: { 'x-session-context': route.request().headers()['x-session-context']! },
    });
  });
  await openPage(page, '/analytics?tab=ai-agent&period=30');
  const section = page.getByRole('region', { name: 'Outcomes by prompt version' });
  await expect(section.getByRole('heading', { name: 'chat-reply.v23' })).toBeVisible({
    timeout: 15_000,
  });
  const evidence = resolve('e2e-artifacts/ai-55');
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(evidence, `prompt-versions-${width}.png`) });
  }
});
