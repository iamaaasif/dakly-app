import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NotificationResponse } from '@dakly/contracts/notifications';

import { type RealtimeEvent, RealtimeClient } from './realtime-client';
import type { LiveFrame, OpenTransport, TransportEvent } from './realtime-transport';

const first = '01930b4e-7c1a-7000-8000-000000000001';
const second = '01930b4e-7c1a-7000-8000-000000000002';
const third = '01930b4e-7c1a-7000-8000-000000000003';
const row = (id: string): LiveFrame => ({
  type: 'notification',
  id,
  data: { id } as NotificationResponse,
});

type Connection = {
  lastId: string | undefined;
  emit: (event: TransportEvent) => void;
  stopped: boolean;
};

function fakeTransport() {
  const connections: Connection[] = [];
  const open: OpenTransport = (lastId, emit) => {
    const connection: Connection = { lastId, emit, stopped: false };
    connections.push(connection);
    return () => (connection.stopped = true);
  };
  return { open, connections, latest: () => connections.at(-1)! };
}

function setup() {
  const socket = fakeTransport();
  const longPoll = fakeTransport();
  const client = new RealtimeClient({
    openSocket: socket.open,
    openLongPoll: longPoll.open,
    // Full jitter at its ceiling, so each delay is the backoff ceiling itself.
    random: () => 0.999999,
  });
  const events: RealtimeEvent[] = [];
  client.onEvent((event) => events.push(event));
  client.connect();
  return { client, socket, longPoll, events };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('RealtimeClient', () => {
  it('reports connected once, then passes frames on', () => {
    const { socket, events } = setup();
    socket.latest().emit({ type: 'open' });
    socket.latest().emit({ type: 'frame', frame: row(first) });
    expect(events).toEqual([
      { type: 'connected', isReconnect: false },
      { type: 'frame', frame: row(first) },
    ]);
  });

  it('drops a notification it has already received, such as one replayed after a reconnect', () => {
    const { socket, events } = setup();
    socket.latest().emit({ type: 'open' });
    socket.latest().emit({ type: 'frame', frame: row(first) });
    socket.latest().emit({ type: 'closed', reason: 'dropped' });
    vi.advanceTimersByTime(1_000);
    socket.latest().emit({ type: 'frame', frame: row(first) });
    socket.latest().emit({ type: 'frame', frame: row(second) });
    const ids = events.flatMap((event) =>
      event.type === 'frame' && event.frame.type === 'notification' ? [event.frame.id] : [],
    );
    expect(ids).toEqual([first, second]);
  });

  it('asks the server to replay after the greatest notification id it received', () => {
    const { socket } = setup();
    expect(socket.latest().lastId).toBeUndefined();
    socket.latest().emit({ type: 'frame', frame: row(second) });
    socket.latest().emit({ type: 'frame', frame: row(first) });
    socket.latest().emit({ type: 'closed', reason: 'dropped' });
    vi.advanceTimersByTime(1_000);
    expect(socket.latest().lastId).toBe(second);
  });

  it('sends every inbox signal, since they carry no id to compare', () => {
    const { socket, events } = setup();
    const signal: LiveFrame = { type: 'inbox', data: { conversationId: first } };
    socket.latest().emit({ type: 'frame', frame: signal });
    socket.latest().emit({ type: 'frame', frame: signal });
    expect(events.filter((event) => event.type === 'frame')).toHaveLength(2);
  });

  it('reports one disconnect per outage and a reconnect when it is back', () => {
    const { socket, events } = setup();
    socket.latest().emit({ type: 'open' });
    socket.latest().emit({ type: 'closed', reason: 'dropped' });
    vi.advanceTimersByTime(1_000);
    socket.latest().emit({ type: 'closed', reason: 'failed' });
    vi.advanceTimersByTime(2_000);
    socket.latest().emit({ type: 'open' });
    expect(events.map((event) => event.type)).toEqual(['connected', 'disconnected', 'connected']);
    expect(events.at(-1)).toEqual({ type: 'connected', isReconnect: true });
  });

  it('waits twice as long after each failure, up to 30 seconds, and starts over after a connection that lasted 30 seconds', () => {
    const { socket } = setup();
    const delays: number[] = [];
    for (let round = 0; round < 7; round++) {
      const before = socket.connections.length;
      socket.latest().emit({ type: 'closed', reason: 'dropped' });
      let waited = 0;
      while (socket.connections.length === before) {
        vi.advanceTimersByTime(100);
        waited += 100;
      }
      delays.push(waited);
    }
    expect(delays).toEqual([1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000]);
    socket.latest().emit({ type: 'open' });
    vi.advanceTimersByTime(60_000);
    socket.latest().emit({ type: 'closed', reason: 'dropped' });
    vi.advanceTimersByTime(1_000);
    expect(socket.connections).toHaveLength(9);
  });

  it('spreads reconnects over the window with the random jitter', () => {
    const socket = fakeTransport();
    const client = new RealtimeClient({
      openSocket: socket.open,
      openLongPoll: fakeTransport().open,
      random: () => 0.25,
    });
    client.connect();
    socket.latest().emit({ type: 'closed', reason: 'dropped' });
    vi.advanceTimersByTime(249);
    expect(socket.connections).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(socket.connections).toHaveLength(2);
  });

  it('moves to long polling after two upgrades that never opened', () => {
    const { socket, longPoll } = setup();
    socket.latest().emit({ type: 'closed', reason: 'failed' });
    vi.advanceTimersByTime(1_000);
    expect(socket.connections).toHaveLength(2);
    socket.latest().emit({ type: 'closed', reason: 'failed' });
    vi.advanceTimersByTime(2_000);
    expect(socket.connections).toHaveLength(2);
    expect(longPoll.connections).toHaveLength(1);
  });

  it('keeps the socket while connections open and then drop', () => {
    const { socket, longPoll } = setup();
    for (let round = 0; round < 3; round++) {
      socket.latest().emit({ type: 'open' });
      socket.latest().emit({ type: 'closed', reason: 'dropped' });
      vi.advanceTimersByTime(30_000);
    }
    expect(longPoll.connections).toHaveLength(0);
  });

  it('tries the socket again after five minutes of long polling and goes back if it fails', () => {
    const { socket, longPoll } = setup();
    socket.latest().emit({ type: 'closed', reason: 'failed' });
    vi.advanceTimersByTime(1_000);
    socket.latest().emit({ type: 'closed', reason: 'failed' });
    vi.advanceTimersByTime(2_000);
    longPoll.latest().emit({ type: 'open' });
    vi.advanceTimersByTime(5 * 60_000);
    expect(longPoll.latest().stopped).toBe(true);
    expect(socket.connections).toHaveLength(3);
    socket.latest().emit({ type: 'closed', reason: 'failed' });
    vi.advanceTimersByTime(4_000);
    expect(longPoll.connections).toHaveLength(2);
  });

  it('stops for good when the session has ended', () => {
    const { socket, events } = setup();
    socket.latest().emit({ type: 'open' });
    socket.latest().emit({ type: 'closed', reason: 'ended' });
    vi.advanceTimersByTime(60_000);
    expect(socket.connections).toHaveLength(1);
    expect(events.at(-1)).toEqual({ type: 'ended' });
  });

  it('passes a long-poll reset on', () => {
    const { socket, events } = setup();
    socket.latest().emit({ type: 'reset' });
    expect(events).toEqual([{ type: 'reset' }]);
  });

  it('ignores a late event from a connection it already left and stops on close', () => {
    const { client, socket, events } = setup();
    const old = socket.latest();
    old.emit({ type: 'closed', reason: 'dropped' });
    vi.advanceTimersByTime(1_000);
    old.emit({ type: 'frame', frame: row(third) });
    expect(events.filter((event) => event.type === 'frame')).toHaveLength(0);
    client.close();
    expect(socket.latest().stopped).toBe(true);
    vi.advanceTimersByTime(60_000);
    expect(socket.connections).toHaveLength(2);
  });
});
