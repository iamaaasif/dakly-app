import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { expect, test, type Page } from '@playwright/test';

import { openPage } from './page-ready';

test.use({ deviceScaleFactor: 1 });

const purchaseId = 'deca4009-edc1-4ff2-9b9b-c8544c0a048c';
const quoteId = '2008f691-57cc-4962-aeb0-72a652ee53ac';
const invoiceId = '611741bb-5884-4069-b659-6f40321fb2c8';
const periodEnd = '2026-12-15T00:00:00Z';
const overview = {
  planCode: 'growth',
  planName: 'Growth',
  status: 'active',
  billingCycle: 'monthly',
  pricePoisha: 349000,
  vatRateBasisPoints: 0,
  nextBillPoisha: 349000,
  trialEndsAt: null,
  periodStart: '2026-11-15T00:00:00Z',
  periodEnd,
  isCancellationScheduled: false,
  pendingPlanName: null,
  pendingBillingCycle: null,
  renewalMethod: 'pay_link',
  usage: [
    { key: 'ai_conversation', used: 1400, allowance: 2000 },
    { key: 'automations', used: 4, allowance: 0, isUnlimited: true },
  ],
};
const creditPool = {
  total: 700,
  fromPlan: 500,
  purchased: 200,
  planAllowance: 2000,
  planResetsAt: periodEnd,
};
const packs = {
  packs: [
    { id: 'small', name: 'Small', credits: 1000, pricePoisha: 40000 },
    { id: 'medium', name: 'Medium', credits: 5000, pricePoisha: 185000 },
    { id: 'large', name: 'Large', credits: 10000, pricePoisha: 350000 },
  ],
  custom: { minPoisha: 20000, maxPoisha: 2000000, stepPoisha: 10000, creditsPerStep: 250 },
  gateways: ['nagad'],
  vatRateBasisPoints: 0,
};

const planFixtures = ['Starter', 'Growth', 'Pro'].map((name, index) => ({
  name,
  code: name.toLowerCase(),
  monthlyPricePoisha: [149000, 349000, 799000][index],
  quarterlyPricePoisha: [402300, 942300, 2157300][index],
  yearlyPricePoisha: [1430400, 3350400, 7670400][index],
  trialDays: 14,
  limits: {
    customers: [2000, 10000, 50000][index],
    seats: [2, 5, 15][index],
    ai_conversation: [500, 2000, 8000][index],
    automations: [3, 8, 10][index],
  },
}));
const invoice = {
  id: invoiceId,
  number: 'DK-2026-011',
  kind: 'invoice',
  status: 'paid',
  issuedAt: overview.periodStart,
  paidAt: overview.periodStart,
  description: 'Growth plan',
  subtotalPoisha: 349000,
  totalPoisha: 349000,
  vatPoisha: 0,
  periodStart: overview.periodStart,
  periodEnd,
  paymentMethod: 'nagad',
  paymentReference: '•••821',
  purchaseKind: 'subscription',
};

test('starts a quoted top-up and reads settlement after the mocked Nagad return', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([{ name: 'dakly_session', value: fixture.token, url: baseURL! }]);
  const nagad = 'https://nagad.example.test/checkout';
  const expiresAt = new Date(Date.now() + 120000).toISOString();
  let statusReads = 0;
  const state = {
    billingStatus: overview.status,
    scheduled: false,
    purchaseStatus: null as string | null,
    quoteExpiry: expiresAt,
  };
  await page.route('**/api/plans', (route) =>
    route.fulfill({
      json: { plans: planFixtures, recommendations: {} },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    }),
  );
  await page.route('**/api/billing/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const tag = route.request().headers()['x-session-context'];
    const respond = (json: unknown) =>
      route.fulfill({ json, headers: tag ? { 'x-session-context': tag } : {} });
    if (path.endsWith('/overview'))
      return respond({
        ...overview,
        status: state.billingStatus,
        isCancellationScheduled: state.scheduled,
        aiCredits: creditPool,
      });
    if (path.endsWith('/invoices')) {
      const cursor = new URL(route.request().url()).searchParams.get('cursor');
      return cursor
        ? respond({
            invoices: [
              {
                ...invoice,
                id: purchaseId,
                number: 'DK-2026-010',
                description: 'Extra AI credits',
                paymentReference: null,
                purchaseKind: 'ai_top_up',
              },
            ],
            nextCursor: null,
          })
        : respond({ invoices: [invoice], nextCursor: invoiceId });
    }
    if (path.endsWith(`/invoices/${invoiceId}`))
      return respond({
        ...invoice,
        lines: [{ name: 'Growth plan', amountPoisha: 349000 }],
        billTo: { name: 'Dhaka Threads', address: null, email: null, vatBin: null },
        vatRateBasisPoints: 0,
      });
    if (path.endsWith('/ai-credit-packs')) return respond(packs);
    if (path.endsWith('/plan-change'))
      return respond({
        pendingPlanCode: null,
        pendingBillingCycle: 'quarterly',
        effectiveAt: periodEnd,
        nextBillPoisha: 942300,
      });
    if (path.endsWith('/ai-credit-quotes')) {
      expect(route.request().postDataJSON()).toEqual({ packId: 'medium' });
      return respond({
        quoteId,
        subtotalPoisha: 185000,
        vatPoisha: 0,
        totalPoisha: 185000,
        credits: 5000,
        expiresAt: state.quoteExpiry,
      });
    }
    const purchase = {
      id: purchaseId,
      credits: 5000,
      totalPoisha: 185000,
      invoiceId: null,
      expiresAt,
    };
    if (path.endsWith('/ai-credit-purchases')) {
      expect(route.request().postDataJSON()).toEqual({ quoteId, gateway: 'nagad' });
      return respond({ ...purchase, status: 'pending', redirectUrl: nagad });
    }
    if (path.endsWith(`/ai-credit-purchases/${purchaseId}`))
      return respond({
        ...purchase,
        status: settlementStatus(state.purchaseStatus, ++statusReads),
        redirectUrl: null,
      });
    return route.continue();
  });
  await page.route(nagad, (route) =>
    route.fulfill({
      status: 302,
      headers: { location: `${baseURL}/billing/ai-credits/${purchaseId}` },
    }),
  );
  await openPage(page, '/billing');
  await expect(page.getByRole('heading', { name: 'AI credits left' })).toBeVisible();
  await expect(
    page.getByText('500 from your plan · 200 purchased', { exact: false }),
  ).toBeVisible();
  const evidence = process.env.PAY9_EVIDENCE;
  if (evidence) await mkdir(evidence, { recursive: true });
  await captureWidths(page, 'overview', evidence);
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(page.getByText('Extra AI credits', { exact: false })).toBeVisible();
  if (evidence) {
    await page.screenshot({ path: resolve(evidence, 'payment-history.png'), fullPage: true });
    await page.getByText('Enter your own amount', { exact: true }).click();
    await page.getByLabel('How much do you want to pay?').fill('500');
    await page.screenshot({ path: resolve(evidence, 'top-up-custom.png'), fullPage: true });
  }
  await page.getByText('5,000 credits', { exact: true }).click();
  await page.getByRole('button', { name: 'Review top-up' }).click();
  const confirmation = page.getByRole('dialog', { name: 'Confirm AI credit top-up' });
  await expect(confirmation.getByText('5,000 AI credits')).toBeVisible();
  await expect(confirmation.getByRole('radio', { name: 'Nagad' })).toBeChecked();
  for (const name of ['bKash', 'City Bank cards', 'Bangla QR']) {
    await expect(confirmation.getByRole('radio', { name: `${name} · Coming soon` })).toBeDisabled();
  }
  if (evidence) {
    await page.screenshot({ path: resolve(evidence, 'top-up-confirmation.png') });
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.screenshot({ path: resolve(evidence, `top-up-confirmation-${width}.png`) });
    }
  }
  await confirmation.getByRole('button', { name: 'Pay ৳1,850 with Nagad' }).click();
  await expect(page).toHaveURL(new RegExp(`/billing/ai-credits/${purchaseId}$`));
  await expect(page.getByRole('heading', { name: 'Payment pending' })).toBeVisible();
  if (evidence) await page.screenshot({ path: resolve(evidence, 'top-up-pending.png') });
  await expect(page.getByRole('heading', { name: 'AI credits added' })).toBeVisible();
  if (evidence) await page.screenshot({ path: resolve(evidence, 'top-up-paid.png') });
  await openPage(page, '/billing/plans');
  await expect(page.getByRole('button', { name: /Quarterly/ })).toBeEnabled();
  await page.getByRole('button', { name: /Quarterly/ }).click();
  await expect(page.getByText('৳9,423')).toBeVisible();
  await page.getByRole('button', { name: 'Monthly' }).click();
  await captureWidths(page, 'plans', evidence);
  await page.setViewportSize({ width: 360, height: 800 });
  await openPage(page, '/billing/invoices');
  const invoiceCards = page.getByRole('list', { name: 'Invoices' });
  const amount = invoiceCards.getByText('৳3,490', { exact: true });
  await amount.scrollIntoViewIfNeeded();
  await expect(amount).toBeInViewport({ ratio: 1 });
  await expect(
    invoiceCards.getByRole('link', { name: `Download invoice ${invoice.number}` }),
  ).toHaveAttribute('href', `/billing/invoices/${invoiceId}/print#print`);
  if (evidence) {
    await expect(page.getByRole('heading', { name: 'Payment methods' })).toBeVisible();
    for (const width of [360, 1440]) {
      await page.setViewportSize({ width, height: 1200 });
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        .toBe(true);
      await page.screenshot({
        path: resolve(evidence, 'payment-methods-' + width + '.png'),
      });
    }
    await openPage(page, '/billing/plans');
    await captureBillingStates(page, evidence, state);
  }
});

test('saves billing information for future invoices and displays Nagad', async ({
  page,
  context,
  baseURL,
}) => {
  const { token } = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([
    { name: 'dakly_session', value: token, url: baseURL!, httpOnly: true, sameSite: 'Lax' },
  ]);
  const { contextTag } = await (await context.request.get('/api/me/context')).json();
  const headers = { Origin: baseURL!, 'X-Session-Context': contextTag };
  const { legalName, email, address, district, vatBin } = await (
    await context.request.get('/api/store')
  ).json();
  const evidence = process.env.PAY9_BILLING_INFO_EVIDENCE;
  if (evidence) await mkdir(evidence, { recursive: true });
  await page.route('**/api/billing/overview', (route) =>
    route.fulfill({
      json: overview,
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    }),
  );
  try {
    await openPage(page, '/billing/invoices');
    await expect(page.getByRole('heading', { name: 'Billing information' })).toBeVisible();
    await expect(page.getByText('Nagad', { exact: true })).toBeVisible();
    await expect(page.getByText('Bangla QR', { exact: true })).toHaveCount(0);
    await page.getByLabel('Billed to').fill('Dhaka Threads Limited');
    await page.getByLabel('Send invoices to').fill('accounts@dhakathreads.example.test');
    await page.getByLabel('Billing address').fill('Dhanmondi, Dhaka');
    await page.getByRole('combobox', { name: 'District' }).click();
    await page.getByRole('option', { name: 'Dhaka', exact: true }).click();
    await page.getByLabel('BIN (optional)').fill('1234567890123');
    await page.getByRole('button', { name: 'Save billing information' }).click();
    await expect(page.getByText('Billing information saved.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Billed to')).toHaveValue('Dhaka Threads Limited');
    await expect(page.getByLabel('Send invoices to')).toHaveValue(
      'accounts@dhakathreads.example.test',
    );
    await expect(page.getByRole('combobox', { name: 'District' })).toHaveText('Dhaka');
    await expect(page.getByLabel('Billing address')).toHaveValue('Dhanmondi, Dhaka');
    await expect(page.getByLabel('BIN (optional)')).toHaveValue('1234567890123');
    await captureWidths(page, 'billing-information', evidence);
  } finally {
    const restore = await context.request.patch('/api/store', {
      headers,
      data: { legalName, email, address, district, vatBin },
    });
    expect(restore.ok()).toBe(true);
  }
});

function settlementStatus(status: string | null, count: number) {
  if (status) return status;
  return count === 1 ? 'pending' : 'paid';
}

async function captureBillingStates(
  page: Page,
  evidence: string,
  state: {
    billingStatus: string;
    scheduled: boolean;
    purchaseStatus: string | null;
    quoteExpiry: string;
  },
) {
  await page.getByRole('button', { name: /Quarterly/ }).click();
  await page.getByRole('button', { name: 'Switch to quarterly' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Quarterly · Effective' })).toBeVisible();
  await page.screenshot({ path: resolve(evidence, 'plan-change-pending.png'), fullPage: true });
  await openPage(page, `/billing/invoices/${invoiceId}/print`);
  await expect(page.getByRole('heading', { name: 'Tax invoice' })).toBeVisible();
  await expect(page.getByText('VAT', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: resolve(evidence, 'receipt.png'), fullPage: true });
  for (const status of ['failed', 'expired', 'cancelled']) {
    state.purchaseStatus = status;
    await openPage(page, `/billing/ai-credits/${purchaseId}`);
    await expect(page.getByRole('heading', { name: `Payment ${status}` })).toBeVisible();
    await page.screenshot({ path: resolve(evidence, `top-up-${status}.png`) });
  }
  state.quoteExpiry = new Date(Date.now() - 1000).toISOString();
  await openPage(page, '/billing');
  await page.getByText('5,000 credits', { exact: true }).click();
  await page.getByRole('button', { name: 'Review top-up' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'This quote expired' })).toBeVisible();
  await page.screenshot({ path: resolve(evidence, 'quote-expired.png') });
  state.scheduled = true;
  await openPage(page, '/billing');
  await expect(page.getByRole('button', { name: /Resume plan|Keep my plan/ })).toBeVisible();
  await page.screenshot({
    path: resolve(evidence, 'cancellation-scheduled.png'),
    fullPage: true,
  });
  state.scheduled = false;
  for (const status of ['read_only', 'cancelled']) {
    state.billingStatus = status;
    await openPage(page, '/billing');
    await expect(page.getByRole('link', { name: 'View plans' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Review top-up' })).toHaveCount(0);
    await page.screenshot({ path: resolve(evidence, `shop-${status}.png`), fullPage: true });
  }
  state.billingStatus = 'active';
  await captureRequestStates(page, evidence);
}

async function captureWidths(page: Page, screen: string, evidence?: string) {
  for (const width of [360, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    if (evidence)
      await page.screenshot({ path: resolve(evidence, `${screen}-${width}.png`), fullPage: true });
  }
}

async function captureRequestStates(page: Page, evidence: string) {
  await page.route('**/api/billing/invoices?*', (route) =>
    route.fulfill({
      json: { invoices: [], nextCursor: null },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    }),
  );
  let releaseOverview = () => {};
  const loading = new Promise<void>((resolveLoading) => {
    releaseOverview = resolveLoading;
  });
  await page.route('**/api/billing/overview', async (route) => {
    await loading;
    await route.fulfill({
      status: 503,
      json: { code: 'SERVICE_UNAVAILABLE', message: 'Unavailable' },
    });
  });
  try {
    await openPage(page, '/billing');
    await expect(
      page.getByText('Your invoices appear here after your first payment.'),
    ).toBeVisible();
    await page.screenshot({ path: resolve(evidence, 'loading-and-empty.png'), fullPage: true });
  } finally {
    releaseOverview();
  }
  await expect(page.getByText('Could not load your plan.')).toBeVisible();
  await page.screenshot({ path: resolve(evidence, 'overview-error.png'), fullPage: true });
}

test('starts Nagad checkout from the due and read-only billing banners', async ({
  page,
  context,
  baseURL,
}) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([{ name: 'dakly_session', value: fixture.token, url: baseURL! }]);
  let status = 'past_due';
  const nagad = 'https://nagad.example.test/plan';
  await page.route('**/api/billing/overview', (route) =>
    route.fulfill({
      json: { ...overview, status, aiCredits: creditPool },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    }),
  );
  await page.route('**/api/billing/subscription-payment', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ gateway: 'nagad' });
    await route.fulfill({
      json: { redirectUrl: nagad },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    });
  });
  await page.route(nagad, (route) => route.fulfill({ body: 'Nagad checkout' }));

  for (const [state, message] of [
    ['past_due', 'Your plan payment is due.'],
    ['read_only', 'Your shop is read-only until you pay for your plan.'],
  ] as const) {
    status = state;
    await openPage(page, '/billing');
    await expect(page.getByText(message)).toBeVisible();
    const pay = page.getByRole('button', { name: 'Pay now with Nagad' });
    await expect(pay).toBeVisible();
    for (const width of [1440, 360]) {
      await page.setViewportSize({ width, height: 900 });
      if (process.env.BILLING_EVIDENCE_DIR) {
        await page.screenshot({
          path: resolve(process.env.BILLING_EVIDENCE_DIR, `plan-payment-${state}-${width}.png`),
        });
      }
    }
    await pay.click();
    await expect(page).toHaveURL(nagad);
  }
});

test('confirms a prorated upgrade and opens Nagad checkout', async ({ page, context, baseURL }) => {
  const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as { token: string };
  await context.addCookies([{ name: 'dakly_session', value: fixture.token, url: baseURL! }]);
  const nagad = 'https://nagad.example.test/upgrade';
  await page.route('**/api/plans', (route) =>
    route.fulfill({ json: { plans: planFixtures, recommendations: {} } }),
  );
  await page.route('**/api/billing/overview', (route) =>
    route.fulfill({
      json: { ...overview, vatRateBasisPoints: 1500, aiCredits: creditPool },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    }),
  );
  await page.route('**/api/billing/subscription-payment/upgrade-quote?planCode=pro', (route) =>
    route.fulfill({
      json: {
        periodEnd,
        remainingPricePoisha: 160_000,
        unusedCreditPoisha: 70_000,
        vatPoisha: 13_500,
        amountPoisha: 103_500,
      },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    }),
  );
  await page.route('**/api/billing/subscription-payment', async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      gateway: 'nagad',
      upgradePlanCode: 'pro',
      maximumAmountPoisha: 103_500,
    });
    await route.fulfill({
      json: { redirectUrl: nagad },
      headers: { 'x-session-context': route.request().headers()['x-session-context'] ?? '' },
    });
  });
  await page.route(nagad, (route) => route.fulfill({ body: 'Nagad checkout' }));

  await openPage(page, '/billing/plans');
  const upgrade = page.getByRole('button', { name: 'Upgrade to Pro' });
  await upgrade.click();
  const dialog = page.getByRole('dialog', { name: 'Upgrade to Pro' });
  await expect(dialog.getByText('Due today')).toBeVisible();
  await expect(dialog.getByText('Credit for unused Growth time')).toBeVisible();
  for (const width of [1440, 360]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    );
    if (process.env.BILLING_EVIDENCE_DIR) {
      await page.screenshot({
        path: resolve(process.env.BILLING_EVIDENCE_DIR, `plan-upgrade-${width}.png`),
      });
    }
  }
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(upgrade).toBeFocused();
  await upgrade.click();
  await dialog.getByRole('button', { name: /Pay.*1,035/ }).click();
  await expect(page).toHaveURL(nagad);
});
