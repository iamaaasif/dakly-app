import { resolve } from 'node:path';

import { expect, test } from '@playwright/test';

import type { NagadShopCredential } from '@dakly/contracts/payments';

import { openPage } from './page-ready';

test.use({ deviceScaleFactor: 1 });

test('connects a shop sandbox account and clears the keys after saving', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  await context.addCookies([{ name: 'dakly_session', value: fixture.token, url: baseURL! }]);
  const session = await context.request.get('/api/me/context');
  expect(session.ok()).toBe(true);
  const { contextTag } = await session.json();
  const selected = await context.request.post('/api/me/active-store', {
    data: { storeId: fixture.storeIds[0] },
    headers: { Origin: baseURL!, 'X-Session-Context': contextTag },
  });
  expect(selected.status()).toBe(204);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const accounts: NagadShopCredential[] = [];
  const callbackUrl = `${baseURL}/api/webhooks/payments/nagad`;
  await page.route('**/api/payment-gateways/nagad', (route) => {
    const headers = { 'x-session-context': route.request().headers()['x-session-context'] ?? '' };
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { accounts, callbackUrl }, headers });
    expect(route.request().postDataJSON()).toEqual({
      mode: 'sandbox',
      merchantId: 'test-merchant',
      merchantPrivateKey: 'test-private-key',
      nagadPublicKey: 'test-public-key',
    });
    const account = { id: 'demo-account', mode: 'sandbox', status: 'connected' } as const;
    accounts.push(account);
    return route.fulfill({ status: 201, json: account, headers });
  });

  const accountsResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/payment-gateways/nagad' &&
      response.request().method() === 'GET',
  );
  await openPage(page, '/billing/shop-payments');
  expect((await accountsResponse).ok()).toBe(true);
  await expect(page.getByRole('heading', { name: 'Shop payments' })).toBeVisible();
  const privateKey = page.getByLabel('Merchant private key');
  await expect(privateKey).toBeVisible();
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 900 });
    if (process.env.PAY6_EVIDENCE) {
      await page.screenshot({
        path: resolve(process.env.PAY6_EVIDENCE, `connect-nagad-${width}.png`),
        fullPage: true,
      });
    }
  }
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Callback URL copied.' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(callbackUrl);
  await page.getByRole('combobox', { name: 'Mode' }).click();
  await page.getByRole('option', { name: 'Sandbox' }).click();
  await page.getByLabel('Merchant ID').fill('test-merchant');
  await privateKey.fill('test-private-key');
  await page.getByLabel('Nagad public key').fill('test-public-key');
  await page.getByRole('button', { name: 'Connect Nagad' }).click();
  await expect(
    page.getByRole('listitem').filter({ hasText: 'Sandbox' }).getByText('Connected'),
  ).toBeVisible();
  await expect(privateKey).toHaveValue('');
  await page.reload();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await expect(privateKey).toHaveValue('');
});

test('replaces keys for the existing mode without exposing saved credentials', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
    token: string;
    storeIds: [string, string];
  };
  await context.addCookies([{ name: 'dakly_session', value: fixture.token, url: baseURL! }]);
  const session = await context.request.get('/api/me/context');
  expect(session.ok()).toBe(true);
  const { contextTag } = await session.json();
  const selected = await context.request.post('/api/me/active-store', {
    data: { storeId: fixture.storeIds[0] },
    headers: { Origin: baseURL!, 'X-Session-Context': contextTag },
  });
  expect(selected.status()).toBe(204);

  let account: NagadShopCredential = { id: 'original', mode: 'sandbox', status: 'needs_attention' };
  await page.route('**/api/payment-gateways/nagad', (route) =>
    route.fulfill({
      json: { accounts: [account], callbackUrl: `${baseURL}/api/webhooks/payments/nagad` },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    }),
  );
  await page.route('**/api/payment-gateways/nagad/original/replace', (route) => {
    expect(route.request().postDataJSON()).toEqual({
      merchantId: 'replacement-merchant',
      merchantPrivateKey: 'replacement-private-key',
      nagadPublicKey: 'replacement-public-key',
    });
    account = { id: 'replacement', mode: 'sandbox', status: 'connected' };
    return route.fulfill({
      status: 201,
      json: account,
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    });
  });

  await openPage(page, '/billing/shop-payments');
  const replace = page.getByRole('button', { name: 'Replace Sandbox keys' });
  await replace.click();
  const dialog = page.getByRole('dialog', { name: 'Replace Sandbox Nagad keys' });
  await expect(dialog.getByLabel('Merchant ID')).toHaveValue('');
  await expect(dialog.getByLabel('Merchant private key')).toHaveValue('');
  await expect(dialog.getByLabel('Nagad public key')).toHaveValue('');
  await expect(dialog.getByRole('combobox')).toHaveCount(0);
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    );
    if (process.env.PAY6_EVIDENCE) {
      await page.screenshot({
        path: resolve(process.env.PAY6_EVIDENCE, `replace-nagad-${width}.png`),
      });
    }
  }
  await dialog.getByLabel('Merchant ID').fill('replacement-merchant');
  await dialog.getByLabel('Merchant private key').fill('replacement-private-key');
  await dialog.getByLabel('Nagad public key').fill('replacement-public-key');
  await dialog.getByRole('button', { name: 'Replace keys' }).click();
  await expect(dialog).toBeHidden();
  await expect(replace).toBeFocused();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sandbox keys replaced.' }),
  ).toBeVisible();
  const sandbox = page.getByRole('listitem').filter({ hasText: 'Sandbox' });
  await expect(sandbox.getByText('Connected')).toBeVisible();
  await sandbox.getByRole('button', { name: 'Replace Sandbox keys' }).click();
  await expect(dialog.getByLabel('Merchant private key')).toHaveValue('');
});
