import { test, expect } from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

test.use({ screenshot: 'off' });

test('a first Google sign-in finishes at the business step and starts on the free plan', async ({
  page,
  context,
  baseURL,
}) => {
  const email = `google.owner.${Date.now()}@browser.test`;
  const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
  try {
    const claims = { sub: `google-${Date.now()}`, email, email_verified: true, name: 'Rina Akter' };
    const signIn = await context.request.post('/api/auth/google', {
      headers: { Origin: baseURL! },
      data: {
        idToken: `fake-google:${JSON.stringify(claims)}`,
        termsVersion: 'browser-fixture-v1',
      },
    });
    expect(signIn.status()).toBe(204);

    await openPage(page, '/dashboard');
    await expect(page).toHaveURL(`${baseURL}/sign-up/business`);
    await expect(page.getByRole('heading', { name: 'Tell us about your business' })).toBeVisible();
    await expect(page.getByLabel('Your name')).toHaveValue('Rina Akter');
    await expect(page.getByLabel('Your name')).toHaveJSProperty('readOnly', true);
    // The old setup address leads to the same step.
    await openPage(page, '/setup');
    await expect(page).toHaveURL(`${baseURL}/sign-up/business`);

    for (const width of [1440, 360]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await page.screenshot({ path: `e2e-artifacts/google-business-${width}.png` });
    }

    await page.getByRole('button', { name: 'Create a free account' }).click();
    await expect(page.getByText('Enter your business name.')).toBeVisible();
    await page.getByLabel('Business name').fill('Rina Fashion');
    await page.getByRole('radio', { name: /^Products/ }).click();
    await page.getByRole('button', { name: 'Create a free account' }).click();
    await expect(page).toHaveURL(`${baseURL}/dashboard`);

    const shop = await database.pool.query(
      'select s.name, s.offering, m.built_in_role, sub.status, p.code from users u join memberships m on m.user_id=u.id join stores s on s.id=m.store_id join subscriptions sub on sub.store_id=s.id join plans p on p.id=sub.plan_id where u.email=$1',
      [email],
    );
    expect(shop.rows).toEqual([
      {
        name: 'Rina Fashion',
        offering: 'products',
        built_in_role: 'owner',
        status: 'active',
        code: 'free',
      },
    ]);

    await openPage(page, '/sign-up/business');
    await expect(page).toHaveURL(`${baseURL}/dashboard`);
  } finally {
    await database.pool.end();
  }
});
