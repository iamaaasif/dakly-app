import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SILENCE_LIMIT_MS, openWebSocket } from './open-websocket';
import type { TransportEvent } from './realtime-transport';

const ROW = '01930b4e-7c1a-7000-8000-000000000001';
const CHAT = '01930b4e-7c1a-7000-8000-0000000000c1';

class FakeSocket {
  onopen: (() => void) | null = null;
  onmessage: ((message: MessageEvent<unknown>) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  sent: string[] = [];
  closedWith: number[] = [];
  send(text: string) {
    this.sent.push(text);
  }

  close(code?: number) {
    this.closedWith.push(code ?? 1000);
  }

  receive(data: unknown) {
    this.onmessage?.({
      data: typeof data === 'string' ? data : JSON.stringify(data),
    } as MessageEvent);
  }

  drop(code: number) {
    this.onclose?.({ code } as CloseEvent);
  }
}

function connect(lastId?: string) {
  const socket = new FakeSocket();
  const events: TransportEvent[] = [];
  const stop = openWebSocket('wss://app.test/api/realtime', () => socket as never)(
    lastId,
    (event) => events.push(event),
  );
  return { socket, events, stop };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('openWebSocket', () => {
  it('sends resume with the last id as soon as the socket opens', () => {
    const { socket } = connect(ROW);
    socket.onopen?.();
    expect(socket.sent.map((text) => JSON.parse(text))).toEqual([{ type: 'resume', lastId: ROW }]);
  });

  it('sends a bare resume on the first connection', () => {
    const { socket } = connect();
    socket.onopen?.();
    expect(JSON.parse(socket.sent[0]!)).toEqual({ type: 'resume' });
  });

  it('is open only after the server says ready, and passes live frames on', async () => {
    const { socket, events } = connect();
    socket.onopen?.();
    socket.receive({ type: 'notification', id: ROW, data: { id: ROW } });
    socket.receive({ type: 'ready' });
    socket.receive({ type: 'inbox', data: { conversationId: CHAT } });
    socket.receive({ type: 'heartbeat' });
    await vi.dynamicImportSettled();
    expect(events).toEqual([
      { type: 'frame', frame: { type: 'notification', id: ROW, data: { id: ROW } } },
      { type: 'open' },
      { type: 'frame', frame: { type: 'inbox', data: { conversationId: CHAT } } },
    ]);
  });

  it.each([
    ['text that is not JSON', 'hello'],
    ['a frame of an unknown type', { type: 'typing' }],
    ['an inbox frame with a bad id', { type: 'inbox', data: { conversationId: '12' } }],
  ])('ignores %s', async (_name, frame) => {
    const { socket, events } = connect();
    socket.receive(frame);
    await vi.dynamicImportSettled();
    expect(events).toEqual([]);
  });

  it('reports failed when the socket closes before ready, dropped after it', () => {
    const before = connect();
    before.socket.drop(1006);
    expect(before.events).toEqual([{ type: 'closed', reason: 'failed' }]);
    const after = connect();
    after.socket.receive({ type: 'ready' });
    after.socket.drop(1006);
    expect(after.events.at(-1)).toEqual({ type: 'closed', reason: 'dropped' });
  });

  it('reports ended for close code 4401, the server saying the session is over', () => {
    const { socket, events } = connect();
    socket.receive({ type: 'ready' });
    socket.drop(4401);
    expect(events.at(-1)).toEqual({ type: 'closed', reason: 'ended' });
  });

  it('closes the socket and reports dropped after 60 seconds with nothing from the server', () => {
    const { socket, events } = connect();
    socket.receive({ type: 'ready' });
    vi.advanceTimersByTime(SILENCE_LIMIT_MS - 1);
    expect(events).toEqual([{ type: 'open' }]);
    vi.advanceTimersByTime(1);
    expect(events.at(-1)).toEqual({ type: 'closed', reason: 'dropped' });
    expect(socket.closedWith).toEqual([1000]);
  });

  it('a heartbeat keeps the connection alive', () => {
    const { socket, events } = connect();
    socket.receive({ type: 'ready' });
    for (let beat = 0; beat < 5; beat++) {
      vi.advanceTimersByTime(25_000);
      socket.receive({ type: 'heartbeat' });
    }
    expect(events).toEqual([{ type: 'open' }]);
  });

  it('reports one close only, and nothing after the client stops it', () => {
    const { socket, events, stop } = connect();
    socket.drop(1006);
    socket.drop(1006);
    expect(events).toHaveLength(1);
    const other = connect();
    other.stop();
    other.socket.drop(1006);
    vi.advanceTimersByTime(SILENCE_LIMIT_MS);
    expect(other.events).toEqual([]);
    stop();
  });
});
