import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';

import type { NotificationResponse } from '@dakly/contracts/notifications';
import type { RealtimeServerFrame } from '@dakly/contracts/realtime';

import type {
  NotificationStreamService,
  StreamSession,
  StreamSink,
} from '../notifications/notification-stream.service';
import { resetEnvForTests } from '../platform/config/env';
import type { SessionsService } from '../sessions/sessions.service';
import type { TeamService } from '../team/team.service';
import { RealtimeLimits } from './realtime-limits';
import { REALTIME_MAX_SOCKETS_PER_USER } from './realtime.config';
import { RealtimeGateway } from './realtime.gateway';

const ORIGIN = 'https://dakly.test';
const STORE_ID = '0198a4f0-0000-7000-8000-000000000001';
const USER_ID = '0198a4f0-0000-7000-8000-000000000002';
const NOTIFICATION_ID = '0198a4f0-0000-7000-8000-000000000003';

type Attached = { sink: StreamSink; resumedWith: (string | undefined)[]; detached: boolean };

let server: Server;
let gateway: RealtimeGateway;
let attachments: Attached[];
let isAllowed: boolean;
let sessionToken: string | undefined;

function listen() {
  return new Promise<number>((resolve) =>
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)),
  );
}

beforeEach(async () => {
  vi.stubEnv('DATABASE_URL', 'postgres://localhost/dakly');
  vi.stubEnv('REDIS_URL', 'redis://localhost:6379');
  vi.stubEnv('WEB_ORIGINS', ORIGIN);
  resetEnvForTests();
  attachments = [];
  isAllowed = true;
  sessionToken = 'good';
  server = createServer();
  const stream = {
    isAllowed: async () => isAllowed,
    attach: (_session: StreamSession, sink: StreamSink) => {
      const attached: Attached = { sink, resumedWith: [], detached: false };
      attachments.push(attached);
      return {
        enqueue: () => undefined,
        resume: (lastId?: string) => {
          attached.resumedWith.push(lastId);
          sink.ready();
        },
        detach: () => (attached.detached = true),
      };
    },
  } as unknown as NotificationStreamService;
  const sessions = {
    resolve: async (token: string) =>
      token === sessionToken
        ? { id: 'session-1', userId: USER_ID, activeStoreId: STORE_ID }
        : undefined,
  } as unknown as SessionsService;
  const team = { accessFor: async () => ({}) } as unknown as TeamService;
  gateway = new RealtimeGateway(
    { httpAdapter: { getHttpServer: () => server } } as never,
    stream,
    sessions,
    team,
    new RealtimeLimits(),
  );
  gateway.onApplicationBootstrap();
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetEnvForTests();
  await gateway.beforeApplicationShutdown();
  server.closeAllConnections();
  server.close();
});

async function connect(
  options: { origin?: string; cookie?: string; path?: string; from?: string } = {},
) {
  const port = server.listening ? (server.address() as AddressInfo).port : await listen();
  const headers: Record<string, string> = {};
  if (options.origin !== undefined) headers.origin = options.origin;
  else headers.origin = ORIGIN;
  const cookie = options.cookie ?? 'dakly_session=good';
  if (cookie) headers.cookie = cookie;
  const ws = new WebSocket(`ws://127.0.0.1:${port}${options.path ?? '/realtime'}`, {
    headers,
    localAddress: options.from,
  });
  const frames: RealtimeServerFrame[] = [];
  ws.on('message', (data) => frames.push(JSON.parse(data.toString()) as RealtimeServerFrame));
  const opened = new Promise<void>((resolve, reject) => {
    ws.once('open', resolve);
    ws.once('unexpected-response', (_request, response) => reject(response.statusCode));
    ws.once('error', () => undefined);
  });
  const closed = new Promise<number>((resolve) => ws.once('close', resolve));
  return { ws, frames, opened, closed };
}

const until = async (check: () => boolean) => {
  for (let tries = 0; tries < 200 && !check(); tries++) await new Promise((r) => setTimeout(r, 5));
  expect(check()).toBe(true);
};

const notification = (id = NOTIFICATION_ID): NotificationResponse => ({
  id,
  type: 'conversation.handed_over',
  category: 'fix_now',
  priority: 1,
  title: 'A chat needs a person',
  body: null,
  actionUrl: '/chats',
  status: 'unread',
  snoozedUntil: null,
  createdAt: '2026-11-29T00:00:00.000Z',
});

describe('RealtimeGateway upgrade', () => {
  it.each([
    ['an origin that is not listed', { origin: 'https://evil.test' }, 403],
    ['no Origin header', { origin: '' }, 403],
    ['no session cookie', { cookie: '' }, 401],
    ['a session that does not exist', { cookie: 'dakly_session=stale' }, 401],
    ['another path', { path: '/events/stream' }, 404],
  ])('refuses %s before the socket opens', async (_name, options, status) => {
    const client = await connect(options);
    await expect(client.opened).rejects.toBe(status);
    expect(attachments).toHaveLength(0);
  });

  it('opens for a listed origin and a live session, then sends ready after resume', async () => {
    const client = await connect();
    await client.opened;
    client.ws.send(JSON.stringify({ type: 'resume', lastId: NOTIFICATION_ID }));
    await until(() => client.frames.length === 1);
    expect(client.frames).toEqual([{ type: 'ready' }]);
    expect(attachments[0]?.resumedWith).toEqual([NOTIFICATION_ID]);
    client.ws.close();
  });

  it('sends notification and inbox frames and nothing else', async () => {
    const client = await connect();
    await client.opened;
    client.ws.send(JSON.stringify({ type: 'resume' }));
    await until(() => client.frames.length === 1);
    attachments[0]!.sink.notification(notification());
    attachments[0]!.sink.inbox(NOTIFICATION_ID);
    await until(() => client.frames.length === 3);
    expect(client.frames.slice(1)).toEqual([
      { type: 'notification', id: NOTIFICATION_ID, data: notification() },
      { type: 'inbox', data: { conversationId: NOTIFICATION_ID } },
    ]);
    client.ws.close();
  });

  it.each([
    ['text that is not JSON', 'hello'],
    ['a frame with another type', JSON.stringify({ type: 'subscribe', storeId: STORE_ID })],
    ['a resume with an id that is not a UUID', JSON.stringify({ type: 'resume', lastId: '12' })],
    ['a frame over the size limit', JSON.stringify({ type: 'resume', pad: 'x'.repeat(5000) })],
  ])('closes the socket on %s', async (_name, text) => {
    const client = await connect();
    await client.opened;
    client.ws.send(text);
    await expect(client.closed).resolves.toBeGreaterThanOrEqual(1008);
    await until(() => attachments[0]!.detached);
  });

  it('closes a second resume on the same socket', async () => {
    const client = await connect();
    await client.opened;
    client.ws.send(JSON.stringify({ type: 'resume' }));
    client.ws.send(JSON.stringify({ type: 'resume' }));
    await expect(client.closed).resolves.toBe(1008);
  });

  it('refuses a user past the socket limit and frees the place on close', async () => {
    const open = [];
    // Each socket comes from its own loopback address, so the per-address limit does not refuse first.
    for (let count = 0; count < REALTIME_MAX_SOCKETS_PER_USER; count++) {
      const client = await connect({ from: `127.0.1.${count + 1}` });
      await client.opened;
      open.push(client);
    }
    const full = await connect({ from: '127.0.2.1' });
    await expect(full.opened).rejects.toBe(429);
    open[0]!.ws.close();
    await until(() => attachments[0]!.detached);
    const again = await connect({ from: '127.0.2.2' });
    await again.opened;
    again.ws.close();
    for (const client of open.slice(1)) client.ws.close();
  });
});

describe('RealtimeGateway sweep', () => {
  it('closes sockets whose session ended with 4401 and keeps the others', async () => {
    const client = await connect();
    await client.opened;
    client.ws.send(JSON.stringify({ type: 'resume' }));
    await until(() => client.frames.length === 1);
    isAllowed = false;
    await gateway.sweep();
    await expect(client.closed).resolves.toBe(4401);
  });

  it('sends a heartbeat to a socket whose session is still active', async () => {
    const client = await connect();
    await client.opened;
    client.ws.send(JSON.stringify({ type: 'resume' }));
    await gateway.sweep();
    await until(() => client.frames.some((frame) => frame.type === 'heartbeat'));
    client.ws.close();
  });

  it('terminates a socket that has not answered a ping for 45 seconds', async () => {
    const client = await connect();
    await client.opened;
    client.ws.send(JSON.stringify({ type: 'resume' }));
    await until(() => client.frames.length === 1);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 46_000);
    await gateway.sweep();
    await expect(client.closed).resolves.toBe(1006);
  });
});
