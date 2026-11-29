import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';

import fastifyCookie from '@fastify/cookie';
import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { type RawData, WebSocket, WebSocketServer } from 'ws';

import {
  REALTIME_MAX_FRAME_BYTES,
  REALTIME_PATH,
  type RealtimeServerFrame,
  type RealtimeClientFrame,
  realtimeClientFrameSchema,
} from '@dakly/contracts/realtime';
import { VISITOR_REALTIME_PATH } from '@dakly/contracts/website-chat';

import { WebsiteVisitorSignalsService } from '../messaging/website-visitor-signals.service';
import {
  type AttachedStream,
  NotificationStreamService,
  type StreamSession,
} from '../notifications/notification-stream.service';
import { loadEnv } from '../platform/config/env';
import { compileProxyTrust } from '../platform/config/trusted-proxies';
import { SESSION_COOKIE } from '../platform/http/session-cookie';
import { SessionsService } from '../sessions/sessions.service';
import { TeamService } from '../team/team.service';
import { clientAddress } from './realtime-address';
import { RealtimeLimits } from './realtime-limits';
import {
  REALTIME_CHECK_CONCURRENCY,
  REALTIME_CLIENT_FRAMES_PER_SECOND,
  REALTIME_MAX_BUFFERED_BYTES,
  REALTIME_PING_MS,
  REALTIME_PONG_TIMEOUT_MS,
  REALTIME_RESUME_TIMEOUT_MS,
} from './realtime.config';
import { refuseUpgrade as refuse } from './refuse-upgrade';
import { VisitorSocketService } from './visitor-socket.service';

// The client reads these codes: 4401 means the session or membership ended, so it must not retry.
const CLOSE_GOING_AWAY = 1001;
const CLOSE_BAD_FRAME = 1008;
const CLOSE_SERVER_ERROR = 1011;
const CLOSE_SESSION_ENDED = 4401;
const TYPING_REPEAT_MS = 3_000;

type LiveSocket = {
  ws: WebSocket;
  session: StreamSession;
  attached: AttachedStream;
  send: (frame: RealtimeServerFrame) => void;
  lastPongAt: number;
  // A staff member typing sends a frame per keystroke; the visitor only needs a change.
  lastTyping?: { key: string; at: number };
};

@Injectable()
export class RealtimeGateway implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly sockets = new Set<LiveSocket>();
  private readonly server = new WebSocketServer({
    noServer: true,
    maxPayload: REALTIME_MAX_FRAME_BYTES,
    perMessageDeflate: false,
  });

  private readonly isTrustedProxy = compileProxyTrust(loadEnv().API_TRUSTED_PROXIES);
  private readonly origins = loadEnv().WEB_ORIGINS;
  private sweeper?: NodeJS.Timeout;
  private isSweeping = false;

  constructor(
    @Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost,
    @Inject(NotificationStreamService) private readonly stream: NotificationStreamService,
    @Inject(SessionsService) private readonly sessions: SessionsService,
    @Inject(TeamService) private readonly team: TeamService,
    @Inject(RealtimeLimits) private readonly limits: RealtimeLimits,
    @Inject(VisitorSocketService) private readonly visitors: VisitorSocketService,
    @Inject(WebsiteVisitorSignalsService) private readonly signals: WebsiteVisitorSignalsService,
  ) {}

  onApplicationBootstrap() {
    const http = this.adapterHost.httpAdapter.getHttpServer() as Server;
    http.on('upgrade', (request, socket, head) => {
      this.upgrade(request, socket, head).catch((error: unknown) => {
        // Name only: the error message can carry cookie or session data.
        this.logger.error(`Upgrade failed: ${error instanceof Error ? error.name : 'unknown'}`);
        refuse(socket, 500, 'Internal Server Error');
      });
    });
    this.sweeper = setInterval(() => void this.sweep(), REALTIME_PING_MS);
    this.sweeper.unref();
  }

  async beforeApplicationShutdown() {
    clearInterval(this.sweeper);
    for (const live of this.sockets) {
      live.ws.close(CLOSE_GOING_AWAY, 'server restarting');
      // A client that never answers the close would keep the HTTP server open.
      setTimeout(() => live.ws.terminate(), 1_000).unref();
    }
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async upgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const address = clientAddress(
      request.socket.remoteAddress,
      request.headers['x-forwarded-for'],
      this.isTrustedProxy,
    );
    // A visitor's Origin is the shop's own site, which the visitor service checks against the shop.
    if (pathname === VISITOR_REALTIME_PATH)
      return this.visitors.upgrade(request, socket, head, address);
    if (pathname !== REALTIME_PATH) return refuse(socket, 404, 'Not Found');
    // Browsers always send Origin on a WebSocket, and a cookie rides along from any site.
    if (!this.origins.includes(request.headers.origin ?? ''))
      return refuse(socket, 403, 'Forbidden');
    if (!this.limits.allowsAttempt(address, Date.now()))
      return refuse(socket, 429, 'Too Many Requests');
    const session = await this.sessionFor(request);
    if (!session) return refuse(socket, 401, 'Unauthorized');
    if (!this.limits.reserve(session)) return refuse(socket, 429, 'Too Many Requests');
    // The client may have gone while the session was read.
    if (socket.destroyed) return this.limits.release(session);
    this.server.handleUpgrade(request, socket, head, (ws) => this.open(ws, session));
  }

  private async sessionFor(request: IncomingMessage): Promise<StreamSession | undefined> {
    const token = fastifyCookie.parse(request.headers.cookie ?? '')[SESSION_COOKIE];
    if (!token) return undefined;
    const session = await this.sessions.resolve(token);
    if (!session?.activeStoreId) return undefined;
    const access = await this.team.accessFor(session.activeStoreId, session.userId);
    if (!access) return undefined;
    return { storeId: session.activeStoreId, userId: session.userId, sessionId: session.id };
  }

  private open(ws: WebSocket, session: StreamSession) {
    const send = (frame: RealtimeServerFrame) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (ws.bufferedAmount > REALTIME_MAX_BUFFERED_BYTES) return ws.terminate();
      ws.send(JSON.stringify(frame));
    };
    const attached = this.stream.attach(session, {
      notification: (data) => send({ type: 'notification', id: data.id, data }),
      inbox: (conversationId) => send({ type: 'inbox', data: { conversationId } }),
      ready: () => send({ type: 'ready' }),
      end: () => ws.close(CLOSE_GOING_AWAY, 'server restarting'),
      fail: () => ws.close(CLOSE_SERVER_ERROR, 'stream failed'),
    });
    const live: LiveSocket = { ws, session, attached, send, lastPongAt: Date.now() };
    this.sockets.add(live);

    let hasResumed = false;
    let windowStartedAt = Date.now();
    let framesInWindow = 0;
    const resumeTimer = setTimeout(
      () => ws.close(CLOSE_BAD_FRAME, 'resume expected'),
      REALTIME_RESUME_TIMEOUT_MS,
    );
    ws.on('pong', () => (live.lastPongAt = Date.now()));
    ws.on('message', (data: RawData, isBinary: boolean) => {
      const now = Date.now();
      if (now - windowStartedAt >= 1_000) {
        windowStartedAt = now;
        framesInWindow = 0;
      }
      if (++framesInWindow > REALTIME_CLIENT_FRAMES_PER_SECOND)
        return ws.close(CLOSE_BAD_FRAME, 'too many frames');
      const frame = isBinary ? undefined : parseFrame(data.toString());
      // The first frame must be `resume`, and it is sent once; `typing` frames follow it.
      if (!frame || hasResumed === (frame.type === 'resume'))
        return ws.close(CLOSE_BAD_FRAME, 'unexpected frame');
      if (frame.type === 'typing') return void this.relayTyping(live, frame);
      hasResumed = true;
      clearTimeout(resumeTimer);
      attached.resume(frame.lastId);
    });
    ws.on('close', () => {
      clearTimeout(resumeTimer);
      this.sockets.delete(live);
      attached.detach();
      this.limits.release(session);
    });
    ws.on('error', () => ws.terminate());
  }

  private async relayTyping(
    live: LiveSocket,
    frame: Extract<RealtimeClientFrame, { type: 'typing' }>,
  ) {
    const key = `${frame.conversationId}:${frame.isTyping}`;
    const now = Date.now();
    if (live.lastTyping?.key === key && now - live.lastTyping.at < TYPING_REPEAT_MS) return;
    live.lastTyping = { key, at: now };
    await this.signals.agentTyping(live.session.storeId, frame.conversationId, frame.isTyping);
  }

  // Every 25 seconds: drop sockets that stopped answering, ping the rest, and check each distinct
  // session and membership once, however many tabs share it.
  async sweep() {
    if (this.isSweeping) return;
    this.isSweeping = true;
    try {
      const now = Date.now();
      this.limits.forgetOldAttempts(now);
      const groups = new Map<string, LiveSocket[]>();
      for (const live of this.sockets) {
        if (now - live.lastPongAt > REALTIME_PONG_TIMEOUT_MS) {
          live.ws.terminate();
          continue;
        }
        live.ws.ping();
        const { storeId, userId, sessionId } = live.session;
        const key = `${storeId}:${userId}:${sessionId}`;
        groups.set(key, [...(groups.get(key) ?? []), live]);
      }
      const pending = [...groups.values()];
      while (pending.length)
        await Promise.all(pending.splice(0, REALTIME_CHECK_CONCURRENCY).map((g) => this.check(g)));
    } finally {
      this.isSweeping = false;
    }
  }

  private async check(group: LiveSocket[]) {
    const session = group[0]!.session;
    let isAllowed = true;
    try {
      isAllowed = await this.stream.isAllowed(session);
    } catch (error) {
      // A database blip must not log everyone out; the next sweep checks again.
      this.logger.error(`Session check failed: ${error instanceof Error ? error.name : 'unknown'}`);
    }
    for (const live of group) {
      if (isAllowed) live.send({ type: 'heartbeat' });
      else live.ws.close(CLOSE_SESSION_ENDED, 'session ended');
    }
  }
}

function parseFrame(text: string) {
  try {
    const parsed = realtimeClientFrameSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
