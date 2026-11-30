import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
} from '@nestjs/common';
import { type RawData, WebSocket, WebSocketServer } from 'ws';

import {
  VISITOR_REALTIME_PROTOCOL,
  type VisitorServerFrame,
  visitorClientFrameSchema,
} from '@dakly/contracts/website-chat';

import { AppError } from '../platform/errors/app-error';
import { VisitorStreamService } from '../visitor-stream/visitor-stream.service';
import { WebsiteChatService } from '../website-chat/website-chat.service';
import { RealtimeLimits } from './realtime-limits';
import {
  REALTIME_CHECK_CONCURRENCY,
  REALTIME_MAX_BUFFERED_BYTES,
  REALTIME_MAX_SOCKETS_PER_VISITOR,
  REALTIME_MAX_VISITOR_SOCKETS_PER_STORE,
  REALTIME_PING_MS,
  REALTIME_PONG_TIMEOUT_MS,
  REALTIME_RESUME_TIMEOUT_MS,
} from './realtime.config';
import { refuseUpgrade } from './refuse-upgrade';

// The widget reads these codes: 4401 means the chat was switched off or the site is no longer
// allowed, so it must not retry.
const CLOSE_GOING_AWAY = 1001;
const CLOSE_BAD_FRAME = 1008;
const CLOSE_SERVER_ERROR = 1011;
const CLOSE_CHAT_ENDED = 4401;

type VisitorIdentity = Awaited<ReturnType<WebsiteChatService['identify']>>;
type LiveVisitor = {
  ws: WebSocket;
  identity: VisitorIdentity;
  origin: string;
  send: (frame: VisitorServerFrame) => void;
  lastPongAt: number;
};

// A visitor's chat window on the realtime gateway (ADR 0013). The visitor token arrives as a
// WebSocket subprotocol and is checked like any visitor call: signature, connection, Origin.
// The socket pushes what the chat already holds, so a closed socket loses nothing.
@Injectable()
export class VisitorSocketService implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger(VisitorSocketService.name);
  private readonly sockets = new Set<LiveVisitor>();
  private readonly limits = new RealtimeLimits({
    perUser: REALTIME_MAX_SOCKETS_PER_VISITOR,
    perStore: REALTIME_MAX_VISITOR_SOCKETS_PER_STORE,
  });

  private readonly server = new WebSocketServer({
    noServer: true,
    // The widget only ever sends `resume`.
    maxPayload: 256,
    perMessageDeflate: false,
    handleProtocols: (protocols) =>
      protocols.has(VISITOR_REALTIME_PROTOCOL) ? VISITOR_REALTIME_PROTOCOL : false,
  });

  private sweeper?: NodeJS.Timeout;
  private isSweeping = false;

  constructor(
    @Inject(WebsiteChatService) private readonly chat: WebsiteChatService,
    @Inject(VisitorStreamService) private readonly stream: VisitorStreamService,
  ) {}

  onApplicationBootstrap() {
    this.sweeper = setInterval(() => void this.sweep(), REALTIME_PING_MS);
    this.sweeper.unref();
  }

  async beforeApplicationShutdown() {
    clearInterval(this.sweeper);
    for (const live of this.sockets) {
      live.ws.close(CLOSE_GOING_AWAY, 'server restarting');
      setTimeout(() => live.ws.terminate(), 1_000).unref();
    }
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  async upgrade(request: IncomingMessage, socket: Duplex, head: Buffer, address: string) {
    if (!this.limits.allowsAttempt(address, Date.now()))
      return refuseUpgrade(socket, 429, 'Too Many Requests');
    const [protocol, token] = String(request.headers['sec-websocket-protocol'] ?? '')
      .split(',')
      .map((value) => value.trim());
    const origin = request.headers.origin;
    if (protocol !== VISITOR_REALTIME_PROTOCOL || !origin)
      return refuseUpgrade(socket, 401, 'Unauthorized');
    let identity;
    try {
      identity = await this.chat.identify(token, origin);
    } catch (error) {
      if (error instanceof AppError) return refuseUpgrade(socket, 401, 'Unauthorized');
      throw error;
    }
    const owner = { storeId: identity.storeId, userId: identity.visitorId };
    if (!this.limits.reserve(owner)) return refuseUpgrade(socket, 429, 'Too Many Requests');
    // The client may have gone while the token was checked.
    if (socket.destroyed) return this.limits.release(owner);
    this.server.handleUpgrade(request, socket, head, (ws) => this.open(ws, identity, origin));
  }

  private open(ws: WebSocket, identity: VisitorIdentity, origin: string) {
    const send = (frame: VisitorServerFrame) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (ws.bufferedAmount > REALTIME_MAX_BUFFERED_BYTES) return ws.terminate();
      ws.send(JSON.stringify(frame));
    };
    const live: LiveVisitor = { ws, identity, origin, send, lastPongAt: Date.now() };
    this.sockets.add(live);
    const feed = this.feed(identity, send, () => ws.close(CLOSE_SERVER_ERROR, 'chat read failed'));
    let hasResumed = false;
    const resumeTimer = setTimeout(
      () => ws.close(CLOSE_BAD_FRAME, 'resume expected'),
      REALTIME_RESUME_TIMEOUT_MS,
    );
    ws.on('pong', () => (live.lastPongAt = Date.now()));
    ws.on('message', (data: RawData, isBinary: boolean) => {
      const frame = isBinary ? undefined : parseFrame(data.toString());
      // The only frame is `resume`, sent once.
      if (!frame || hasResumed) return ws.close(CLOSE_BAD_FRAME, 'unexpected frame');
      hasResumed = true;
      clearTimeout(resumeTimer);
      feed.resume(frame.lastId);
    });
    ws.on('close', () => {
      clearTimeout(resumeTimer);
      this.sockets.delete(live);
      this.limits.release({ storeId: identity.storeId, userId: identity.visitorId });
      feed.stop();
    });
    ws.on('error', () => ws.terminate());
  }

  // What one socket sends: the chat rows after the last one it sent, in order, one step at a time,
  // so replayed rows go out before live ones. A signal only says that there may be more.
  private feed(
    identity: VisitorIdentity,
    send: (frame: VisitorServerFrame) => void,
    fail: () => void,
  ) {
    let cursor: string | undefined;
    let isLive = false;
    let isStopped = false;
    let work = Promise.resolve();
    const enqueue = (step: () => Promise<void>) => {
      work = work
        .then(() => (isStopped ? undefined : step()))
        .catch((error: unknown) => {
          this.logger.error(
            `Visitor socket failed: ${error instanceof Error ? error.name : 'unknown'}`,
          );
          fail();
        });
    };
    const catchUp = () =>
      enqueue(async () => {
        for (const frame of await this.chat.messageFrames(identity, cursor)) {
          if (frame.type === 'message') cursor = frame.id;
          send(frame);
        }
      });
    let stopListening = () => {};
    const listening = this.stream.listen(identity.storeId, identity.visitorId, (signal) => {
      if (!isLive) return;
      if (signal.kind === 'message') catchUp();
      else if (signal.kind === 'typing')
        send({ type: 'typing', data: { isTyping: signal.isTyping } });
      else send({ type: 'seen', data: { seenAt: signal.seenAt } });
    });
    enqueue(async () => {
      stopListening = await listening;
    });
    return {
      resume: (lastId?: string) => {
        cursor = lastId;
        isLive = true;
        catchUp();
        enqueue(async () => send({ type: 'ready' }));
      },
      stop: () => {
        isStopped = true;
        void listening.then(
          () => stopListening(),
          () => undefined,
        );
      },
    };
  }

  // Every 25 seconds: drop sockets that stopped answering, ping the rest, and close the ones
  // whose site or channel was removed. Each site and origin is checked once, however many
  // windows are open on it.
  async sweep() {
    if (this.isSweeping) return;
    this.isSweeping = true;
    try {
      const now = Date.now();
      this.limits.forgetOldAttempts(now);
      const groups = new Map<string, LiveVisitor[]>();
      for (const live of this.sockets) {
        if (now - live.lastPongAt > REALTIME_PONG_TIMEOUT_MS) {
          live.ws.terminate();
          continue;
        }
        live.ws.ping();
        const { storeId, channelConnectionId } = live.identity;
        const key = `${storeId}|${channelConnectionId}|${live.origin}`;
        groups.set(key, [...(groups.get(key) ?? []), live]);
      }
      const pending = [...groups.values()];
      while (pending.length)
        await Promise.all(pending.splice(0, REALTIME_CHECK_CONCURRENCY).map((g) => this.check(g)));
    } finally {
      this.isSweeping = false;
    }
  }

  private async check(group: LiveVisitor[]) {
    const { identity, origin } = group[0]!;
    let isAllowed = true;
    try {
      isAllowed = await this.chat.isOriginAllowed(
        identity.storeId,
        identity.channelConnectionId,
        origin,
      );
    } catch (error) {
      // A database blip must not end every chat; the next sweep checks again.
      this.logger.error(`Visitor check failed: ${error instanceof Error ? error.name : 'unknown'}`);
    }
    for (const live of group) {
      if (isAllowed) live.send({ type: 'heartbeat' });
      else live.ws.close(CLOSE_CHAT_ENDED, 'chat ended');
    }
  }
}

function parseFrame(text: string) {
  try {
    const parsed = visitorClientFrameSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
