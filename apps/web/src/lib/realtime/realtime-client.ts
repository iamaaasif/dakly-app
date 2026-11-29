import type { OpenTransport, LiveFrame, TransportEvent } from './realtime-transport';

export type RealtimeEvent =
  | { type: 'frame'; frame: LiveFrame }
  // Live and replayed. After a reconnect the app reads its data again, because inbox signals are
  // not replayed.
  | { type: 'connected'; isReconnect: boolean }
  | { type: 'disconnected' }
  // The long-poll server lost its place, so frames may be missing.
  | { type: 'reset' }
  | { type: 'ended' };

type Options = {
  openSocket: OpenTransport;
  openLongPoll: OpenTransport;
  // A number in [0, 1); replaced in tests.
  random?: () => number;
};

const BACKOFF_START_MS = 1_000;
const BACKOFF_CAP_MS = 30_000;
// A connection that lasted this long was healthy, so the next drop starts the backoff again.
const HEALTHY_MS = 30_000;
const FAILED_UPGRADES_BEFORE_LONG_POLL = 2;
// A network that blocked WebSockets earlier may have changed, such as a phone leaving a Wi-Fi.
const TRY_SOCKET_AGAIN_MS = 5 * 60_000;
const SEEN_IDS_LIMIT = 1_000;

// One live connection to the server for a signed-in tab. It prefers the WebSocket, falls back to
// long polling after two failed upgrades, reconnects with exponential backoff and jitter, asks the
// server to replay after the last notification it received, and drops a notification it has seen.
export class RealtimeClient {
  private readonly listeners = new Set<(event: RealtimeEvent) => void>();
  private readonly seen = new Set<string>();
  private readonly random: () => number;
  private transport: 'socket' | 'long-poll' = 'socket';
  private failedUpgrades = 0;
  private attempt = 0;
  private lastId: string | undefined;
  private stop: (() => void) | undefined;
  // Counts connections, so an event from one this client already left is ignored.
  private generation = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private socketRetryTimer: ReturnType<typeof setTimeout> | undefined;
  private openedAt: number | undefined;
  private isRunning = false;
  private isDown = false;
  private hasConnected = false;

  constructor(private readonly options: Options) {
    this.random = options.random ?? Math.random;
  }

  onEvent(listener: (event: RealtimeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  connect() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.start();
  }

  close() {
    this.isRunning = false;
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.socketRetryTimer);
    this.leave();
    this.listeners.clear();
  }

  private start() {
    const generation = ++this.generation;
    const open = this.transport === 'socket' ? this.options.openSocket : this.options.openLongPoll;
    this.stop = open(this.lastId, (event) => {
      if (generation === this.generation) this.handle(event);
    });
  }

  private handle(event: TransportEvent) {
    if (event.type === 'frame') return this.receive(event.frame);
    if (event.type === 'reset') return this.emit({ type: 'reset' });
    if (event.type === 'open') return this.opened();
    this.closed(event.reason);
  }

  private receive(frame: LiveFrame) {
    if (frame.type === 'notification') {
      if (this.seen.has(frame.id)) return;
      this.seen.add(frame.id);
      // A Set iterates in insertion order, so this forgets the oldest id.
      if (this.seen.size > SEEN_IDS_LIMIT) this.seen.delete(this.seen.values().next().value!);
      // Ids are UUID v7, so a later row has a greater id.
      if (!this.lastId || frame.id > this.lastId) this.lastId = frame.id;
    }
    this.emit({ type: 'frame', frame });
  }

  private opened() {
    this.openedAt = Date.now();
    this.failedUpgrades = 0;
    this.isDown = false;
    this.emit({ type: 'connected', isReconnect: this.hasConnected });
    this.hasConnected = true;
    if (this.transport === 'long-poll' && !this.socketRetryTimer)
      this.socketRetryTimer = setTimeout(() => this.trySocketAgain(), TRY_SOCKET_AGAIN_MS);
  }

  private closed(reason: 'failed' | 'dropped' | 'ended') {
    this.stop = undefined;
    if (reason === 'ended') {
      this.isRunning = false;
      clearTimeout(this.socketRetryTimer);
      this.emit({ type: 'ended' });
      return;
    }
    if (this.openedAt !== undefined && Date.now() - this.openedAt >= HEALTHY_MS) this.attempt = 0;
    this.openedAt = undefined;
    if (!this.isDown) {
      this.isDown = true;
      this.emit({ type: 'disconnected' });
    }
    if (reason === 'failed' && this.transport === 'socket') {
      this.failedUpgrades += 1;
      if (this.failedUpgrades >= FAILED_UPGRADES_BEFORE_LONG_POLL) this.transport = 'long-poll';
    }
    // Full jitter: spreads the tabs of a deploy over the whole window instead of in waves.
    const ceiling = Math.min(BACKOFF_CAP_MS, BACKOFF_START_MS * 2 ** this.attempt);
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => this.start(), this.random() * ceiling);
  }

  private trySocketAgain() {
    this.socketRetryTimer = undefined;
    if (!this.isRunning || this.transport !== 'long-poll') return;
    this.transport = 'socket';
    // One failed upgrade sends it back to long polling.
    this.failedUpgrades = FAILED_UPGRADES_BEFORE_LONG_POLL - 1;
    clearTimeout(this.reconnectTimer);
    this.leave();
    this.start();
  }

  private leave() {
    this.generation += 1;
    this.stop?.();
    this.stop = undefined;
  }

  private emit(event: RealtimeEvent) {
    for (const listener of [...this.listeners]) listener(event);
  }
}
