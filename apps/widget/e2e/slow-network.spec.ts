import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { FakeChatServer } from './fake-chat-server';

const server = new FakeChatServer();
test.beforeAll(() => server.start());
test.afterAll(() => server.stop());
test.beforeEach(() => {
  server.messages.length = 0;
  server.received.length = 0;
  server.phones.length = 0;
  server.blocksSockets = false;
});

// About "slow 3G": 400 kbit/s down, 400 ms round trip.
async function slow3g(page: Page) {
  const client = await page.context().newCDPSession(page);
  await client.send('Network.enable');
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: (400 * 1024) / 8,
    uploadThroughput: (400 * 1024) / 8,
  });
}

const panel = (page: Page) => page.locator('#dakly-widget >> .panel');
const bubbles = (page: Page) => page.locator('#dakly-widget >> .bubble');

async function openChat(page: Page) {
  await page.goto(`${server.url}/page`);
  await page.locator('#dakly-widget >> .launcher').click();
  await expect(panel(page)).toBeVisible();
}

test('on a slow phone the launcher appears, the chat opens as a full-screen sheet and sends', async ({
  page,
}) => {
  await slow3g(page);
  await openChat(page);
  const box = (await panel(page).boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 1);
  await expect(bubbles(page).first()).toContainText('আসসালামু আলাইকুম');
  await page.locator('#dakly-widget >> textarea').fill('দাম কত?');
  await page.keyboard.press('Enter');
  await expect(bubbles(page).filter({ hasText: 'দাম কত?' })).toHaveCount(1, { timeout: 20_000 });
  await expect(page.locator('#dakly-widget >> .bubble.sending')).toHaveCount(0, {
    timeout: 20_000,
  });
  server.reply('৫০০ টাকা');
  await expect(bubbles(page).filter({ hasText: '৫০০ টাকা' })).toHaveCount(1, { timeout: 20_000 });
});

async function offline(context: BrowserContext, isOffline: boolean) {
  await context.setOffline(isOffline);
}

test('a message sent while offline arrives once after the connection returns', async ({
  page,
  context,
}) => {
  await openChat(page);
  await offline(context, true);
  await page.locator('#dakly-widget >> textarea').fill('অর্ডার করতে চাই');
  await page.keyboard.press('Enter');
  await expect(page.locator('#dakly-widget >> .bubble.failed')).toHaveCount(1);
  await expect(page.locator('#dakly-widget >> .banner')).toBeVisible();
  await offline(context, false);
  await expect
    .poll(() => server.messages.filter((m) => m.from === 'visitor').length, { timeout: 20_000 })
    .toBe(1);
  await expect(page.locator('#dakly-widget >> .bubble.failed')).toHaveCount(0);
  expect(server.received).toHaveLength(1);
});

test('a reply sent while the socket is down shows once, with nothing missing, after it reconnects', async ({
  page,
}) => {
  await openChat(page);
  server.dropSockets();
  server.reply('এক');
  server.reply('দুই');
  await expect(bubbles(page).filter({ hasText: 'এক' })).toHaveCount(1, { timeout: 40_000 });
  await expect(bubbles(page).filter({ hasText: 'দুই' })).toHaveCount(1);
  server.reply('তিন');
  await expect(bubbles(page).filter({ hasText: 'তিন' })).toHaveCount(1, { timeout: 20_000 });
  expect(await bubbles(page).allTextContents()).toEqual([
    expect.stringContaining('আসসালামু'),
    'এক',
    'দুই',
    'তিন',
  ]);
});

test('a network that blocks sockets still gets replies, by long polling', async ({ page }) => {
  server.blocksSockets = true;
  await openChat(page);
  await expect(page.locator('#dakly-widget >> .banner')).toBeVisible();
  server.reply('পোলিং চলছে');
  await expect(bubbles(page).filter({ hasText: 'পোলিং চলছে' })).toHaveCount(1, { timeout: 60_000 });
});

test('a hidden tab holds no socket and shows what it missed when it returns', async ({ page }) => {
  await openChat(page);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  server.reply('অনুপস্থিত');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(bubbles(page).filter({ hasText: 'অনুপস্থিত' })).toHaveCount(1, { timeout: 20_000 });
});

test('the phone number is asked only after the first reply, and saved from a slow phone', async ({
  page,
}) => {
  await slow3g(page);
  await openChat(page);
  const ask = page.locator('#dakly-widget >> .phone');
  await page.locator('#dakly-widget >> textarea').fill('দাম কত?');
  await page.keyboard.press('Enter');
  await expect(bubbles(page).filter({ hasText: 'দাম কত?' })).toHaveCount(1, { timeout: 20_000 });
  await expect(ask).toBeHidden();
  server.reply('৫০০ টাকা');
  await expect(ask).toBeVisible({ timeout: 20_000 });
  await page.locator('#dakly-widget >> .phone input').fill('01712345678');
  await page.locator('#dakly-widget >> .phone .save').click();
  await expect.poll(() => server.phones, { timeout: 20_000 }).toEqual(['01712345678']);
  await expect(page.locator('#dakly-widget >> .phone form')).toBeHidden();
});
