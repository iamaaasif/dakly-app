import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import type { AskDaklyAnswer } from '@dakly/contracts/assistant';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('opens private history from the Ask Dakly panel', async ({ page, context, baseURL }) => {
  const { token, storeIds } = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: string[];
  };
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  const selected = await context.request.post('/api/me/active-store', {
    data: { storeId: storeIds[0] },
    headers: { Origin: baseURL! },
  });
  expect(selected.status()).toBe(204);
  const { contextTag } = await (await context.request.get('/api/me/context')).json();
  const headers = { 'x-session-context': contextTag };
  const thread = '5e94c310-dd11-4a7f-bed1-1a2cd89ea300';
  const createdAt = '2026-12-03T04:00:00.000Z';
  await page.route('**/api/assistant/threads', (route) =>
    route.fulfill({
      headers,
      json: {
        items: [{ id: thread, title: 'গত মাসে কত বিক্রি হয়েছে?', createdAt }],
        nextCursor: null,
      },
    }),
  );
  await page.route(`**/api/assistant/threads/${thread}`, (route) =>
    route.fulfill({
      headers,
      json: {
        items: [
          {
            id: 'question',
            role: 'user',
            text: 'গত মাসে কত বিক্রি হয়েছে?',
            sources: [],
            restricted: false,
            createdAt,
          },
          {
            id: 'answer',
            role: 'assistant',
            text: 'গত মাসে মোট ৳৩,৪২,৮০০ বিক্রি হয়েছে।',
            sources: ['Orders, last 30 days'],
            restricted: false,
            createdAt,
          },
        ],
        nextCursor: null,
      },
    }),
  );
  await openPage(page, '/dashboard?ask=open');
  await page.getByRole('link', { name: 'Full view' }).click();
  const history = page.getByRole('region', { name: 'Conversation history' });
  await history.getByRole('button', { name: 'গত মাসে কত বিক্রি হয়েছে?' }).click();
  await expect(page).toHaveURL(new RegExp(`thread=${thread}`));
  await expect(page.getByText('গত মাসে মোট ৳৩,৪২,৮০০ বিক্রি হয়েছে।')).toBeVisible();
  await page.reload();
  await expect(page.getByText('From Orders, last 30 days')).toBeVisible();
  const evidence = resolve(process.cwd(), 'e2e-artifacts/home-6');
  await mkdir(evidence, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({
      path: resolve(evidence, `ask-dakly-history-${width}.png`),
      animations: 'disabled',
    });
  }
});

test('asks Dakly AI from the header on the dashboard', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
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

  // The fake model has no script here, so the answer is saved; the API side is covered by its own tests.
  const answer: AskDaklyAnswer = {
    kind: 'answer',
    text: 'You sold ৳3,42,800 from 904 orders in the last 30 days, up 18.4% on the 30 days before.',
    sources: ['Orders, last 30 days'],
    creditsLeft: 24,
  };
  const asked: unknown[] = [];
  await page.route('**/api/assistant/messages', async (route) => {
    asked.push(route.request().postDataJSON());
    await new Promise((release) => setTimeout(release, 400));
    await route.fulfill({ json: answer, headers: { 'x-session-context': contextTag } });
  });

  await openPage(page, '/dashboard');
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: testInfo.outputPath(`header-${width}.png`) });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Ask Dakly AI' }).click();
  await expect(page).toHaveURL(/ask=open/);
  const panel = page.getByRole('complementary', { name: 'Dakly AI' });
  await expect(panel.getByText('Knows you’re on Dashboard')).toBeVisible();

  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`welcome-${width}.png`) });
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await panel.getByRole('button', { name: 'Explain my campaign performance' }).click();
  await expect(panel.getByText('Reading your shop’s reports…')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('reading-1440.png') });
  await expect(panel.getByText(answer.kind === 'answer' ? answer.text : '')).toBeVisible();
  await expect(panel.getByText('From Orders, last 30 days')).toBeVisible();
  expect(asked).toEqual([{ question: 'Explain my campaign performance', history: [] }]);
  for (const [width, height] of [
    [1440, 900],
    [360, 800],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.screenshot({ path: testInfo.outputPath(`answer-${width}.png`) });
  }

  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel).toBeHidden();
  await expect(page).not.toHaveURL(/ask=open/);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('button', { name: 'Ask Dakly AI' }).click();
  await panel.getByRole('textbox', { name: 'Ask Dakly AI' }).fill('Which product sells best?');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByText(answer.text, { exact: true })).toHaveCount(2);
  // The conversation survives closing and reopening the panel.
  expect(asked).toMatchObject([
    { question: 'Explain my campaign performance', history: [] },
    { question: 'Which product sells best?', history: [{}, {}] },
  ]);
});
