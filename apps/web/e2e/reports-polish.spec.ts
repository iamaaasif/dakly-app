import { expect, test } from '@playwright/test';

import { openPage } from './page-ready';

test('opens the sales and conversation reports in the branded workspace', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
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
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await openPage(page, '/analytics?tab=overview&period=90&compare=off');
    await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Money from your marketing' })).toBeVisible();
    if (process.env.POLISH_EVIDENCE) {
      await page.screenshot({ path: testInfo.outputPath('reports-sales-' + width + '.png') });
      if (width === 360) await page.getByRole('button', { name: 'Open navigation' }).click();
      await page.screenshot({ path: testInfo.outputPath('sidebar-' + width + '.png') });
      if (width === 360) await page.getByRole('button', { name: 'Close navigation' }).click();
    }
    const reportTabs = page.getByRole('navigation', { name: 'Analytics tabs' });
    await reportTabs.getByRole('link', { name: 'Chats', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Conversation trends' })).toBeVisible();
    await expect(reportTabs.getByRole('link', { name: 'Chats', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (process.env.POLISH_EVIDENCE) {
      await page.screenshot({ path: testInfo.outputPath('reports-chats-' + width + '.png') });
    }
    await reportTabs.getByRole('link', { name: 'Sales', exact: true }).click();
    await expect(page).toHaveURL(/period=90&compare=off/);
    await expect(page.getByRole('heading', { name: 'Money from your marketing' })).toBeVisible();
  }
});
