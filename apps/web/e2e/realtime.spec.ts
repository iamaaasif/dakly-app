import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type WebSocketRoute,
} from '@playwright/test';

import { createDatabase } from '@dakly/db/client';

import { openPage } from './page-ready';

// Live updates over the socket, on the network failures the staff app meets: a dropped socket, a
// network that refuses WebSockets, a phone offline for a while and a slow connection.
test.use({ screenshot: 'off' });
test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

const fixture = JSON.parse(process.env.BROWSER_FIXTURE!) as {
  token: string;
  storeIds: [string, string];
};
const [storeId] = fixture.storeIds;
const database = createDatabase(process.env.DATABASE_ADMIN_URL!);
// The web app has no Valkey client of its own; the API's is borrowed to announce a row as the worker does.
const { Redis } = createRequire(resolve(process.cwd(), '../../packages/core/package.json'))(
  'ioredis',
) as {
  Redis: new (url: string) => {
    publish: (channel: string, message: string) => Promise<number>;
    disconnect: () => void;
  };
};
const valkey = new Redis(process.env.REDIS_URL!);
const created = {
  conversationId: '',
  contactId: '',
  connectionId: '',
  userId: '',
};
const notificationIds: string[] = [];

// A UUID v7: later calls sort after earlier ones, as the server's replay expects.
let lastTime = 0;
function uuidV7() {
  lastTime = Math.max(Date.now(), lastTime + 1);
  const hex = lastTime.toString(16).padStart(12, '0');
  const random = randomUUID().replaceAll('-', '');
  return `${hex.slice(0, 8)}-${hex.slice(8)}-7${random.slice(1, 4)}-8${random.slice(4, 7)}-${random.slice(7, 19)}`;
}

test.beforeAll(async () => {
  await database.pool.query(
    "update stores set extensions = array['sales', 'chats', 'social_auto_post', 'physical_shop'] where id = $1",
    [storeId],
  );
  await database.pool.query(
    'insert into ai_agent_settings (store_id, is_auto_reply_on) values ($1, true) on conflict do nothing',
    [storeId],
  );
  const member = await database.pool.query<{ user_id: string }>(
    "select user_id from memberships where store_id = $1 and status = 'active' order by created_at limit 1",
    [storeId],
  );
  created.userId = member.rows[0]!.user_id;
  created.connectionId = randomUUID();
  await database.pool.query(
    `insert into channel_connections (id, store_id, kind, external_account_id, display_name)
     values ($1::uuid, $2, 'facebook_page', $1::text, 'Dhaka Threads')`,
    [created.connectionId, storeId],
  );
  created.contactId = randomUUID();
  await database.pool.query(
    "insert into contacts (id, store_id, name, source, kind) values ($1, $2, 'Nusrat Realtime', 'messenger', 'chat_only')",
    [created.contactId, storeId],
  );
  const identityId = randomUUID();
  await database.pool.query(
    `insert into contact_identities (id, store_id, contact_id, channel_connection_id, channel, external_id)
     values ($1::uuid, $2, $3, $4, 'messenger', $1::text)`,
    [identityId, storeId, created.contactId, created.connectionId],
  );
  created.conversationId = randomUUID();
  await database.pool.query(
    `insert into conversations (id, store_id, contact_id, channel_connection_id, channel, status,
       responder, unread_count, last_message_at, last_message_preview, window_expires_at)
     values ($1, $2, $3, $4, 'messenger', 'open', 'human', 1, now(), 'Delivery koto din lagbe?',
       now() + interval '23 hours')`,
    [created.conversationId, storeId, created.contactId, created.connectionId],
  );
  await database.pool.query(
    `insert into messages (id, store_id, conversation_id, direction, author_type, kind, body, status,
       sender_identity_id, created_at)
     values ($1, $2, $3, 'in', 'customer', 'text', 'Order ta kobe pabo?', 'received', $4, now())`,
    [randomUUID(), storeId, created.conversationId, identityId],
  );
});

test.afterAll(async () => {
  try {
    await database.pool.query('delete from notifications where id = any($1::uuid[])', [
      notificationIds,
    ]);
    await database.pool.query('delete from messages where conversation_id = $1', [
      created.conversationId,
    ]);
    await database.pool.query('delete from conversations where id = $1', [created.conversationId]);
    await database.pool.query('delete from contact_identities where contact_id = $1', [
      created.contactId,
    ]);
    await database.pool.query('delete from contacts where id = $1', [created.contactId]);
    await database.pool.query('delete from channel_connections where id = $1', [
      created.connectionId,
    ]);
    // The fixture's cleanup does not know this table, and the app can add the row itself.
    await database.pool.query('delete from ai_agent_settings where store_id = $1', [storeId]);
  } finally {
    valkey.disconnect();
    await database.pool.end();
  }
});

async function signIn(context: BrowserContext, baseURL: string) {
  await context.addCookies([
    { name: 'dakly_session', value: fixture.token, url: baseURL, httpOnly: true, sameSite: 'Lax' },
  ]);
  const response = await context.request.post('/api/me/active-store', {
    headers: { Origin: baseURL },
    data: { storeId },
  });
  expect(response.status()).toBe(204);
}

// What a second person at the shop does: reply from another device. The page under test only
// learns of it through the realtime connection, the worker's inbox signal and a read of the chat.
async function replyFromAnotherDevice(context: BrowserContext, baseURL: string, body: string) {
  const response = await context.request.post(
    `/api/conversations/${created.conversationId}/replies`,
    {
      headers: { Origin: baseURL },
      data: { body, operationKey: randomUUID() },
    },
  );
  expect(response.status(), await response.text()).toBeLessThan(300);
}

// Lets a test refuse or cut the page's WebSockets and see every frame the server sent.
async function watchSocket(page: Page) {
  const state = {
    isBlocked: false,
    open: [] as WebSocketRoute[],
    frames: [] as { type: string; id?: string }[],
    attempts: 0,
  };
  await page.routeWebSocket(/\/api\/realtime$/, (route) => {
    state.attempts += 1;
    if (state.isBlocked) return void route.close({ code: 1011, reason: 'blocked by the test' });
    route.connectToServer();
    state.open.push(route);
  });
  page.on('websocket', (socket) =>
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string') state.frames.push(JSON.parse(payload));
    }),
  );
  return {
    state,
    cut: () => {
      for (const route of state.open.splice(0))
        void route.close({ code: 1011, reason: 'cut by the test' });
    },
  };
}

async function insertNotification(id: string, title: string) {
  notificationIds.push(id);
  await database.pool.query(
    `insert into notifications (id, store_id, user_id, category, type, priority, title, dedupe_key)
     values ($1::uuid, $2, $3, 'fix_now', 'conversation.handed_over', 1, $4, $5)`,
    [id, storeId, created.userId, title, id],
  );
}

// The chat is open, so a reply from another device shows as a new message in its thread. The reply
// is saved at once; the worker's signal, or a read after reconnecting, is what brings it to the page.
const shown = (page: Page, text: string) => page.getByText(text, { exact: false }).first();
async function openChat(page: Page) {
  await openPage(page, '/chats');
  await page.getByText('Nusrat Realtime').first().click();
  // The first message of the thread shows once its messages have loaded, so a reply sent after this
  // reaches the page only through the connection.
  await expect(page.getByText('Order ta kobe pabo?')).toBeVisible();
}

test('shows a reply from another device without a reload', async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!);
  const socket = await watchSocket(page);
  await openChat(page);
  await expect.poll(() => socket.state.frames.some((frame) => frame.type === 'ready')).toBe(true);
  await replyFromAnotherDevice(context, baseURL!, 'Dhaka te 2 din lagbe');
  await expect(shown(page, 'Dhaka te 2 din lagbe')).toBeVisible({ timeout: 20_000 });
  // The page learned of it from the worker's signal on the socket, not from a reload.
  expect(socket.state.frames.some((frame) => frame.type === 'inbox')).toBe(true);
});

test('catches up after the socket is cut and cannot reconnect for a while', async ({
  page,
  context,
  baseURL,
}, info) => {
  await signIn(context, baseURL!);
  const socket = await watchSocket(page);
  await openChat(page);
  await expect.poll(() => socket.state.frames.some((frame) => frame.type === 'ready')).toBe(true);
  socket.state.isBlocked = true;
  socket.cut();
  await replyFromAnotherDevice(context, baseURL!, 'Cut kora socket er por reply');
  await page.waitForTimeout(3_000);
  const networkRestoredAt = performance.now();
  socket.state.isBlocked = false;
  await expect(shown(page, 'Cut kora socket er por reply')).toBeVisible({ timeout: 30_000 });
  await info.attach('chat-recovery-ms', {
    body: String(Math.round(performance.now() - networkRestoredAt)),
    contentType: 'text/plain',
  });
  expect(socket.state.attempts).toBeGreaterThan(1);
});

test('replays the notifications it missed once each, with no gap and no repeat', async ({
  page,
  context,
  baseURL,
}, info) => {
  await signIn(context, baseURL!);
  const socket = await watchSocket(page);
  await openPage(page, '/chats');
  await expect.poll(() => socket.state.frames.some((frame) => frame.type === 'ready')).toBe(true);
  const live = uuidV7();
  await insertNotification(live, 'Live card');
  await valkey.publish(`notifications:${storeId}`, `${live} ${created.userId}`);
  await expect
    .poll(() => socket.state.frames.filter((frame) => frame.type === 'notification').length)
    .toBe(1);

  socket.state.isBlocked = true;
  socket.cut();
  const missed = [uuidV7(), uuidV7(), uuidV7()];
  for (const [index, id] of missed.entries())
    await insertNotification(id, `Missed card ${index + 1}`);
  // Short, so the client does not give up on the socket and move to long polling, which these
  // frame checks would not see.
  const networkRestoredAt = performance.now();
  socket.state.isBlocked = false;
  await expect
    .poll(() => socket.state.frames.filter((frame) => frame.type === 'notification').length, {
      timeout: 30_000,
    })
    .toBe(4);
  await info.attach('notification-recovery-ms', {
    body: String(Math.round(performance.now() - networkRestoredAt)),
    contentType: 'text/plain',
  });
  // Give a late repeat time to show up before the order is checked.
  await page.waitForTimeout(1_500);
  const ids = socket.state.frames
    .filter((frame) => frame.type === 'notification')
    .map((frame) => frame.id);
  expect(ids).toEqual([live, ...missed]);
});

test('falls back to long polling when the network refuses WebSockets', async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, baseURL!);
  const socket = await watchSocket(page);
  socket.state.isBlocked = true;
  const firstPoll = page.waitForRequest(
    (request) => request.url().includes('/api/realtime/poll') && request.method() === 'POST',
    {
      timeout: 30_000,
    },
  );
  await openChat(page);
  await firstPoll;
  expect(socket.state.attempts).toBeGreaterThanOrEqual(2);
  await replyFromAnotherDevice(context, baseURL!, 'Long poll diye reply');
  await expect(shown(page, 'Long poll diye reply')).toBeVisible({ timeout: 20_000 });
});

test('catches up after the phone is offline for a few seconds', async ({
  page,
  context,
  baseURL,
}) => {
  await signIn(context, baseURL!);
  await openChat(page);
  await context.setOffline(true);
  await replyFromAnotherDevice(context, baseURL!, 'Offline er por reply');
  await page.waitForTimeout(3_000);
  await context.setOffline(false);
  await expect(shown(page, 'Offline er por reply')).toBeVisible({ timeout: 40_000 });
});

test('keeps live updates working on a slow 3G connection', async ({ page, context, baseURL }) => {
  await signIn(context, baseURL!);
  const socket = await watchSocket(page);
  await openChat(page);
  await expect.poll(() => socket.state.frames.some((frame) => frame.type === 'ready')).toBe(true);
  const session = await context.newCDPSession(page);
  // The "Slow 3G" preset of Chrome's tools: 400 ms of latency and about 400 kbit/s each way.
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: (400 * 1024) / 8,
    uploadThroughput: (400 * 1024) / 8,
  });
  await replyFromAnotherDevice(context, baseURL!, 'Slow 3G te reply');
  await expect(shown(page, 'Slow 3G te reply')).toBeVisible({ timeout: 45_000 });
  socket.cut();
  await replyFromAnotherDevice(context, baseURL!, 'Slow 3G te socket kete');
  await expect(shown(page, 'Slow 3G te socket kete')).toBeVisible({ timeout: 60_000 });
  await session.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
});
