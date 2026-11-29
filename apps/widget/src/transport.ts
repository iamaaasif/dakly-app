import type { VisitorServerFrame } from '@dakly/contracts/website-chat';

import type { Api } from './api';

// The same strings as `VISITOR_REALTIME_PATH` and `VISITOR_REALTIME_PROTOCOL` in the contracts.
// The widget cannot import that package: it would bring zod into a file every visitor downloads.
// transport.spec.ts checks that they still match.
export const SOCKET_PATH = '/realtime/visitor';
export const SOCKET_PROTOCOL = 'dakly.visitor.v1';

// Silence for this long means the connection is dead (the server sends a heartbeat every 25 s).
const SILENCE_MS = 60_000;
const BACKOFF_START_MS = 1_000;
const BACKOFF_MAX_MS = 30_000;
// After this many upgrades in a row that never opened, the network probably blocks sockets.
const FAILURES_BEFORE_POLLING = 2;
// While polling, a socket is tried again this often.
const RETRY_SOCKET_MS = 120_000;
const CLOSE_CHAT_ENDED = 4401;

export type TransportState = 'connecting' | 'live' | 'down' | 'ended';
export type TransportHandlers = {
  frame: (frame: VisitorServerFrame) => void;
  state: (state: TransportState) => void;
  // The id to resume from; asked again at every reconnect.
  lastId: () => string | undefined;
};

export type Transport = { start: () => void; stop: () => void };

type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
  random: () => number;
};
const realTimers: Timers = {
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: (handle) => clearTimeout(handle as number),
  random: () => Math.random(),
};

export function parseFrame(text: string): VisitorServerFrame | undefined {
  try {
    const frame = JSON.parse(text) as { type?: unknown };
    const known = ['ready', 'heartbeat', 'message', 'typing', 'seen'];
    return typeof frame.type === 'string' && known.includes(frame.type)
      ? (frame as VisitorServerFrame)
      : undefined;
  } catch {
    return undefined;
  }
}

export class SocketTransport implements Transport {
  private socket?: WebSocket;
  private retry?: unknown;
  private watchdog?: unknown;
  private failures = 0;
  private isStopped = true;

  constructor(
    private readonly url: () => string,
    private readonly token: () => string | undefined,
    private readonly handlers: TransportHandlers,
    // Called when the socket cannot be opened; the controller then polls instead.
    private readonly onBlocked: () => void,
    private readonly timers: Timers = realTimers,
    private readonly open: (url: string, protocols: string[]) => WebSocket = (url, protocols) =>
      new WebSocket(url, protocols),
  ) {}

  start() {
    this.isStopped = false;
    this.connect();
  }

  stop() {
    this.isStopped = true;
    this.timers.clearTimeout(this.retry);
    this.timers.clearTimeout(this.watchdog);
    this.socket?.close();
    this.socket = undefined;
  }

  private connect() {
    const token = this.token();
    if (this.isStopped || !token) return;
    this.handlers.state('connecting');
    let hasOpened = false;
    const socket = this.open(this.url(), [SOCKET_PROTOCOL, token]);
    this.socket = socket;
    socket.onopen = () => {
      hasOpened = true;
      socket.send(JSON.stringify({ type: 'resume', lastId: this.handlers.lastId() }));
      this.watch();
    };
    socket.onmessage = (event) => {
      this.watch();
      const frame = typeof event.data === 'string' ? parseFrame(event.data) : undefined;
      if (!frame) return;
      if (frame.type === 'ready') {
        this.failures = 0;
        this.handlers.state('live');
      }
      this.handlers.frame(frame);
    };
    socket.onclose = (event) => {
      if (this.socket !== socket) return;
      this.timers.clearTimeout(this.watchdog);
      if (event.code === CLOSE_CHAT_ENDED) return this.handlers.state('ended');
      this.handlers.state('down');
      if (!hasOpened && ++this.failures >= FAILURES_BEFORE_POLLING) return this.onBlocked();
      this.schedule();
    };
  }

  private watch() {
    this.timers.clearTimeout(this.watchdog);
    this.watchdog = this.timers.setTimeout(() => this.socket?.close(), SILENCE_MS);
  }

  // Full jitter: a deploy drops every visitor at once, and this spreads them out again.
  private schedule() {
    if (this.isStopped) return;
    const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_START_MS * 2 ** Math.min(this.failures, 5));
    this.retry = this.timers.setTimeout(() => this.connect(), this.timers.random() * ceiling);
  }

  // After the network comes back there is no reason to wait out the backoff.
  reconnectNow() {
    if (this.isStopped) return;
    this.timers.clearTimeout(this.retry);
    if (this.socket?.readyState !== WebSocket.OPEN) this.connect();
  }
}

export class PollTransport implements Transport {
  private controller?: AbortController;
  private isStopped = true;
  private retryAt?: unknown;

  constructor(
    private readonly api: Api,
    private readonly handlers: TransportHandlers,
    // The server sends 401 when the token ended; the controller starts a new session.
    private readonly onUnauthorized: () => void,
    private readonly onRetrySocket: () => void,
    private readonly timers: Timers = realTimers,
  ) {}

  start() {
    this.isStopped = false;
    this.retryAt = this.timers.setTimeout(() => this.onRetrySocket(), RETRY_SOCKET_MS);
    void this.loop();
  }

  stop() {
    this.isStopped = true;
    this.timers.clearTimeout(this.retryAt);
    this.controller?.abort();
  }

  private async loop() {
    let wait = BACKOFF_START_MS;
    while (!this.isStopped) {
      this.controller = new AbortController();
      const result = await this.api.poll(this.handlers.lastId(), this.controller.signal);
      if (this.isStopped) return;
      if (!result.ok) {
        this.handlers.state('down');
        if (result.failure.kind === 'unauthorized') return this.onUnauthorized();
        if (result.failure.kind === 'forbidden') return this.handlers.state('ended');
        await new Promise((resolve) => this.timers.setTimeout(() => resolve(undefined), wait));
        wait = Math.min(BACKOFF_MAX_MS, wait * 2);
        continue;
      }
      wait = BACKOFF_START_MS;
      this.handlers.state('live');
      for (const frame of result.value.frames) this.handlers.frame(frame);
    }
  }
}
