import { expect, test } from '@playwright/test';

import { openPage } from './page-ready';

test('opens a guide lesson and keeps the catalog usable at phone and desktop widths', async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  const { token } = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await openPage(page, '/video-guide');
    await expect(page.getByRole('heading', { name: 'Video guide' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    if (process.env.POLISH_EVIDENCE) {
      await page.screenshot({
        path: testInfo.outputPath(`video-guide-${viewport.width}.png`),
        fullPage: true,
      });
    }

    const topics = page.getByRole('navigation', { name: 'Guide topics' });
    await topics.getByRole('link', { name: 'Getting started' }).click();
    await expect(page).toHaveURL(/topic=getting-started/);
    await expect(page.getByRole('heading', { name: 'Chats and AI agent' })).toHaveCount(0);
    const lesson = page.getByRole('button', { name: /Connect your Facebook Page/ });
    await lesson.click();
    const panel = page.getByRole('dialog', { name: 'Connect your Facebook Page' });
    await expect(page.locator('dialog:modal')).toHaveCount(1);
    await expect(panel.getByRole('link', { name: 'Open Integrations' })).toHaveAttribute(
      'href',
      '/integrations',
    );
    expect(await panel.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
      true,
    );
    if (process.env.POLISH_EVIDENCE) {
      await page.screenshot({
        path: testInfo.outputPath(`video-guide-lesson-${viewport.width}.png`),
      });
    }
    await panel.getByRole('button', { name: 'Next lesson' }).click();
    await expect(page.getByRole('dialog', { name: 'Add your business details' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(lesson).toBeFocused();
  }
});
