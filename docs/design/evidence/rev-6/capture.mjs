import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import console from 'node:console';
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';

import { requireFreePort } from '../../../../scripts/browser-process.mjs';
import { capturePosCsv } from './pos-csv.mjs';

const web = new URL('../../../../apps/web/', import.meta.url);
const admin = new URL('../../../../apps/admin/', import.meta.url);
const requireWeb = createRequire(new URL('package.json', web));
const requireProviders = createRequire(
  new URL('../../../../packages/providers/package.json', import.meta.url),
);
const { chromium } = requireWeb('@playwright/test');
const { SignJWT } = requireProviders('jose');
const { defaultAgentAbilities, defaultHandoverRules } = requireWeb(
  '@dakly/contracts/ai-agent-settings',
);
const contextTag = 'rev-6-synthetic';
const userId = '00000000-0000-4000-8000-000000000001';
const store = { storeId: '00000000-0000-4000-8000-000000000002', name: 'Review Shop' };
const date = '2026-12-01T04:00:00.000Z';
const zeroes = Array(30).fill('0');
const count = { current: 0, previous: 0 };
const money = { currentPoisha: '0', previousPoisha: '0' };
const countCard = { total: '0', previous: '0', points: zeroes };
const step = { count: 0, percentOfPrevious: null };
const current = { from: '2026-11-02', through: '2026-12-01' };
const empty = { items: [], nextCursor: null };
let library = empty;
let channels = empty;
let posts = empty;
let conversations = empty;

const connectedPage = {
  id: '00000000-0000-4000-8000-000000000004',
  kind: 'facebook_page',
  displayName: 'Review Shop Page',
  externalAccountId: '1001',
  status: 'active',
  isAiLive: true,
  followerCount: null,
  tokenExpiresAt: null,
  connectedAt: date,
  disconnectedAt: null,
};

const draftPost = {
  id: '00000000-0000-4000-8000-000000000005',
  kind: 'post',
  caption: 'A synthetic draft',
  mediaFileIds: [],
  photos: [],
  linkUrl: null,
  firstComment: null,
  isAiWritten: false,
  brief: null,
  createdByUserId: userId,
  approvedByUserId: null,
  approvedAt: null,
  createdAt: date,
  updatedAt: date,
  targets: [],
};

const conversation = {
  id: '00000000-0000-4000-8000-000000000006',
  contactId: '00000000-0000-4000-8000-000000000007',
  contactName: 'Review Customer',
  contactKind: 'chat_only',
  labels: [],
  channel: 'messenger',
  status: 'open',
  responder: 'ai',
  assigneeUserId: null,
  handoverReason: null,
  handoverSummary: null,
  handedOverAt: null,
  aiResumesAt: null,
  lastMessageAt: date,
  lastMessagePreview: 'Do you have this in blue?',
  lastMessageFrom: 'customer',
  intentTag: null,
  suggestedReply: null,
  windowExpiresAt: null,
  unreadCount: 0,
};

const replies = {
  '/me/context': {
    user: { id: userId, name: 'Review Owner' },
    hasMemberships: true,
    currentStore: {
      ...store,
      canViewSocial: true,
      canEditSocial: true,
      canViewAnalytics: true,
      canViewCustomers: true,
      canCreateCustomer: true,
      canViewSegments: true,
      canEditSegments: true,
      canViewOrders: true,
      canEditOrders: true,
      canViewChats: true,
      canViewDueBook: true,
      canEditDueBook: true,
      canViewStoreSettings: true,
      canEditStoreSettings: true,
      canEditProducts: true,
    },
    contextTag,
  },
  '/me/stores': { items: [store], nextCursor: null },
  '/notifications': empty,
  '/announcements': { items: [] },
  '/store/closure': { status: 'active', deleteAfter: null },
  '/contacts': { ...empty, total: 0 },
  '/contacts/counts': {
    all: 0,
    customers: 0,
    new: 0,
    returning: 0,
    vip: 0,
    inactive: 0,
    highValue: 0,
    atRisk: 0,
    boughtMoreThanOnce: 0,
    canReceiveMarketing: 0,
  },
  '/contacts/tags': [],
  '/segments': empty,
  '/segments/counts': { all: 0, active: 0, archived: 0 },
  '/content-pieces/credits': { allowance: 50, remaining: 50, resetsAt: '2027-01-01T00:00:00Z' },
  '/dashboard': {
    asOf: date,
    timeZone: 'Asia/Dhaka',
    cards: {
      orders: countCard,
      newCustomers: countCard,
      sales: { totalPoisha: '0', previousPoisha: '0', pointsPoisha: zeroes },
    },
  },
  '/conversations/counts': {
    all: 0,
    ai_handling: 0,
    mine: 0,
    unassigned: 0,
    unread: 0,
    needsYou: 0,
    snoozed: 0,
    resolved: 0,
  },
  '/orders': {
    ...empty,
    counts: { to_confirm: 0, to_pack: 0 },
    alerts: { waiting: 0, highRisk: 0, codAwaitingOrders: 0, codAwaitingPoisha: '0' },
  },
  '/setup-checklist': {
    hidden: false,
    steps: ['add_store_details', 'connect_channel', 'add_products'].map((id) => ({
      id,
      done: false,
    })),
  },
  '/due-book/customers': empty,
  '/due-book/summary': {
    totalOwedPoisha: 0,
    customersOwing: 0,
    overdueOwedPoisha: 0,
    overdueCustomers: 0,
    neverRemindedCustomers: 0,
    collectedLast7DaysPoisha: 0,
  },
  '/ai-agent/settings': {
    version: 1,
    isAutoReplyOn: true,
    replyLanguage: 'match_customer',
    abilities: defaultAgentAbilities,
    handoverRules: defaultHandoverRules,
    handoverRulesSaved: true,
    returnToAiMinutes: null,
    extraRules: null,
  },
  '/ai-agent/settings/usage': { allowance: 50, remaining: 50, periodEnd: '2027-01-01T00:00:00Z' },
  '/conversations/labels': [],
  '/conversations/assignees': [],
  '/social/platform-interests': { platforms: [] },
  '/admin/auth/session': { id: userId, name: 'Review Staff', role: 'super_admin' },
  '/admin/stores': { rows: [], cursor: null },
  '/admin/data-requests': { requests: [] },
  '/admin/abuse-reports': empty,
  '/store/attribution': { windowDays: 3, rebuilding: false, processedOrders: null },
  '/analytics/overview': {
    asOf: date,
    timeZone: 'Asia/Dhaka',
    current,
    previous: { from: '2026-10-03', through: '2026-11-01' },
    marketing: { revenue: money, orders: count, dailyRevenuePoisha: zeroes },
    messages: {
      sent: count,
      deliveredPercent: null,
      tappedPeople: count,
      tapPercent: null,
      cost: money,
    },
    returnPerTaka: null,
    weeklyRevenue: [],
    previousWeeklyRevenuePoisha: [],
    channels: [],
    best: { campaign: null, channel: null, mostMoneyChannel: null, automation: null },
    funnel: { sent: step, delivered: step, read: step, tapped: step, ordered: step },
  },
  '/analytics/campaigns': { current, campaigns: [] },
  '/analytics/automations': { current, automations: [] },
  '/analytics/social-posts': { current, posts: [], totals: { reach: 0, reactions: 0 } },
};

function readFixture(url) {
  switch (url.pathname) {
    case '/content-pieces':
      return library;
    case '/channel-connections':
      return channels;
    case '/posts':
      return posts;
    case '/conversations': {
      const query = url.searchParams.get('q');
      return query && !conversation.contactName.toLowerCase().includes(query.toLowerCase())
        ? empty
        : conversations;
    }
    default:
      return replies[url.pathname];
  }
}

const missingReplies = new Set();
const api = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const path = url.pathname;
  if (path === '/realtime') {
    response.writeHead(426).end();
    return;
  }
  if (path === '/realtime/poll') {
    await delay(500);
    response.writeHead(200, {
      'content-type': 'application/json',
      'x-session-context': contextTag,
    });
    response.end(JSON.stringify({ pollId: userId, reset: false, frames: [] }));
    return;
  }
  const body = request.method === 'GET' ? readFixture(url) : undefined;
  if (!body) missingReplies.add(`${request.method} ${path}`);
  response.writeHead(body ? 200 : 404, {
    'content-type': 'application/json',
    'x-session-context': contextTag,
  });
  response.end(JSON.stringify(body ?? { message: 'Missing response in the review fixture.' }));
});

await Promise.all([requireFreePort(36741), requireFreePort(36743)]);
await new Promise((resolve, reject) => {
  api.once('error', reject);
  api.listen(0, '127.0.0.1', resolve);
});
const apiOrigin = `http://127.0.0.1:${api.address().port}`;
const nextProcesses = [];
function startNext(directory, port, environment) {
  const next = spawn(
    process.execPath,
    [
      requireWeb.resolve('next/dist/bin/next'),
      'dev',
      '--port',
      String(port),
      '--hostname',
      '127.0.0.1',
    ],
    { cwd: directory, env: { ...process.env, ...environment }, stdio: 'inherit' },
  );
  nextProcesses.push(next);
  return next;
}

async function waitForNext(next, origin, headers) {
  for (let attempt = 0; ; attempt += 1) {
    assert.equal(next.exitCode, null, 'Local Next.js process exited');
    if (
      await globalThis.fetch(`${origin}/sign-in`, { headers }).then(
        (response) => response.ok,
        () => false,
      )
    )
      return;
    assert.ok(attempt < 60, 'Local Next.js process did not become ready');
    await delay(500);
  }
}

const webOrigin = 'http://127.0.0.1:36741';
const adminOrigin = 'http://127.0.0.1:36743';
const issuer = 'https://review-fixture.cloudflareaccess.com';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const key = { ...publicKey.export({ format: 'jwk' }), alg: 'RS256', kid: contextTag };
const assertion = await new SignJWT({ email: 'review-staff@example.test', type: 'app' })
  .setProtectedHeader({ alg: key.alg, kid: key.kid })
  .setIssuer(issuer)
  .setAudience(contextTag)
  .setSubject(userId)
  .setIssuedAt()
  .setExpirationTime('15m')
  .sign(privateKey);
const adminHeaders = { 'cf-access-jwt-assertion': assertion };
let browser;
try {
  const webNext = startNext(web, 36741, { WEB_API_URL: apiOrigin });
  const adminNext = startNext(admin, 36743, {
    ADMIN_API_URL: apiOrigin,
    ADMIN_ORIGIN: adminOrigin,
    CLOUDFLARE_ACCESS_ISSUER: issuer,
    CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS: JSON.stringify({ keys: [key] }),
    CLOUDFLARE_ACCESS_AUDIENCE: contextTag,
  });
  await waitForNext(webNext, webOrigin);
  browser = await chromium.launch();
  const mobile = {
    viewport: { width: 360, height: 800 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  };
  const context = await browser.newContext(mobile);
  await context.addCookies([{ name: 'dakly_session', value: contextTag, url: webOrigin }]);
  let page = await context.newPage();
  page.setDefaultNavigationTimeout(120_000);
  page.setDefaultTimeout(60_000);

  async function capture(name, target, { fullPage = true } = {}) {
    await target.waitFor({ state: 'visible' });
    const width = await page.locator('html').evaluate(async (element) => {
      await element.ownerDocument.fonts.ready;
      return element.scrollWidth;
    });
    assert.equal(width, 360, name);
    assert.deepEqual(
      await page
        .getByRole('alert')
        .filter({ hasText: /retry|missing response/i })
        .allTextContents(),
      [],
      name,
    );
    await page.screenshot({
      path: fileURLToPath(new URL(`${name}-360.png`, import.meta.url)),
      fullPage,
      style: 'nextjs-portal { display: none }',
    });
    console.log(`Captured ${name} at 360 px`);
  }

  await page.goto(`${webOrigin}/content-studio?tab=library`);
  await capture('library-empty', page.getByText('Nothing saved yet.', { exact: false }));
  library = {
    items: [
      {
        id: '00000000-0000-4000-8000-000000000003',
        kind: 'facebook_post',
        language: 'bn',
        body: 'নতুন জামা এসেছে।',
        createdByUserId: userId,
        isAiWritten: false,
        aiRunId: null,
        createdAt: date,
        updatedAt: date,
      },
    ],
    nextCursor: null,
  };
  await page.reload();
  await page.getByText(library.items[0].body, { exact: true }).waitFor();
  await page.getByRole('searchbox', { name: 'Search saved writing' }).fill('winter');
  await capture('library-no-match', page.getByText('No saved writing matches.'));
  await page.getByRole('searchbox', { name: 'Search saved writing' }).fill('');
  await page.getByText(library.items[0].body, { exact: true }).waitFor();

  await page.goto(`${webOrigin}/social`);
  await page.getByRole('button', { name: 'Connect account', exact: false }).waitFor();
  await capture('social-hub-empty', page.getByText('No drafts yet.', { exact: false }));

  await page.goto(`${webOrigin}/social/posts`);
  await capture('my-posts-no-channel', page.getByRole('heading', { name: 'Connect your channel' }));

  await page.goto(`${webOrigin}/customers`);
  await page.getByRole('link', { name: 'Create an order' }).waitFor();
  await page.getByRole('link', { name: 'Manage contacts' }).waitFor();
  await page.getByRole('link', { name: 'Connect a channel' }).waitFor();
  await capture('customers-empty-actions', page.getByRole('heading', { name: 'No customers yet' }));

  await page.goto(`${webOrigin}/segments`);
  await capture('segments-empty', page.getByRole('heading', { name: /have any segment yet/ }));

  await page.goto(`${webOrigin}/due-book`);
  await page.getByRole('button', { name: 'Add baki', exact: true }).waitFor();
  await capture('due-book-empty', page.getByText('No one owes you here.', { exact: false }));

  await capturePosCsv(page, webOrigin, capture);

  await page.goto(`${webOrigin}/dashboard`);
  await page.getByText('0 of 3 done', { exact: true }).waitFor();
  await page.getByText(/Sales from orders placed during these dates/).waitFor();
  await capture(
    'dashboard-new-shop',
    page.getByText('Nothing needs you right now.', { exact: true }),
  );
  await page.getByRole('button', { name: 'Ask Dakly AI', exact: true }).click();
  await capture(
    'ask-dakly-first-open',
    page.getByText('Dakly AI suggests. You approve before anything is sent.'),
    { fullPage: false },
  );

  await page.goto(`${webOrigin}/dashboard?notifications=all`);
  let sheet = page.getByRole('dialog', { name: 'Notifications' });
  await capture(
    'notifications-todo-empty',
    sheet.getByText('Problems to fix and ideas to sell more show up here.'),
    { fullPage: false },
  );
  await sheet.getByRole('tab', { name: 'Done', exact: true }).click();
  sheet = page.getByRole('dialog', { name: 'Notifications' });
  await capture(
    'notifications-done-empty',
    sheet.getByText('Notifications you mark done show up here.'),
    { fullPage: false },
  );
  await page.keyboard.press('Escape');
  await sheet.waitFor({ state: 'hidden' });

  for (const [tab, name, text] of [
    ['campaigns', 'campaigns', 'No campaigns were sent in this period'],
    ['automations', 'automations', 'No automation was live in this period.'],
    ['social', 'social-posts', 'No post was published in this period.'],
  ]) {
    await page.goto(`${webOrigin}/analytics?tab=${tab}`);
    await page.getByText(/For campaign and workflow messages, your window is 3 days/).waitFor();
    await capture(`reports-${name}-empty`, page.getByText(text, { exact: false }));
  }
  channels = { ...empty, items: [connectedPage] };
  posts = { ...empty, items: [draftPost] };
  await page.goto(`${webOrigin}/social/posts?date=2026-12-01`);
  await page.getByRole('button', { name: 'List', pressed: true }).waitFor();
  await page.getByRole('link', { name: 'Plan your first post' }).waitFor();
  await capture('my-posts-list-empty', page.getByText('No posts in this month.'));

  await page.goto(`${webOrigin}/chats`);
  await capture('inbox-connected-empty', page.getByText('No chats here yet.'));
  conversations = { ...empty, items: [conversation] };
  await page.reload();
  await page.getByText(conversation.contactName, { exact: true }).waitFor();
  const search = page.getByRole('searchbox', { name: 'Search chats' });
  await search.fill('winter');
  await capture('inbox-no-match', page.getByText('No chats match.'));
  await search.fill('');
  await page.getByText(conversation.contactName, { exact: true }).waitFor();

  await waitForNext(adminNext, adminOrigin, adminHeaders);
  await context.close();
  const staffContext = await browser.newContext(mobile);
  await staffContext.route(`${adminOrigin}/**`, (route) =>
    route.continue({ headers: { ...route.request().headers(), ...adminHeaders } }),
  );
  page = await staffContext.newPage();
  page.setDefaultNavigationTimeout(120_000);
  page.setDefaultTimeout(60_000);
  for (const [route, name, message] of [
    ['shops', 'admin-shops-empty', 'No shops match.'],
    ['data-requests', 'admin-data-requests-empty', 'No requests here.'],
    ['abuse-reports', 'admin-abuse-reports-empty', 'No reports match these filters.'],
  ]) {
    await page.goto(`${adminOrigin}/${route}`);
    await capture(name, page.getByText(message, { exact: true }));
  }
  assert.deepEqual([...missingReplies], [], 'Unmatched local API requests');
} finally {
  await browser?.close();
  for (const next of nextProcesses) next.kill();
  api.close();
}
