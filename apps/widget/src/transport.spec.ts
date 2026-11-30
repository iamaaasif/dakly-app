import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { VISITOR_REALTIME_PATH, VISITOR_REALTIME_PROTOCOL } from '@dakly/contracts/website-chat';

import type { Api } from './api';
import {
  PollTransport,
  SOCKET_PATH,
  SOCKET_PROTOCOL,
  SocketTransport,
  parseFrame,
} from './transport';

class FakeSocket {
  static all: FakeSocket[] = [];
  static readonly OPEN = 1;
  readyState = 0;
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (event: { data: unknown }) => void;
  onclose?: (event: { code: number }) => void;
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    FakeSocket.all.push(this);
  }

  send(text: string) {
    this.sent.push(text);
  }

  close() {
    this.onclose?.({ code: 1000 });
  }

  serverSays(frame: object) {
    this.onmessage?.({ data: JSON.stringify(frame) });
  }
}

function build() {
  const frames: object[] = [];
  const states: string[] = [];
  const blocked = vi.fn();
  const transport = new SocketTransport(
    () => 'ws://api/realtime/visitor',
    () => 'token-1',
    {
      frame: (frame) => frames.push(frame),
      state: (state) => states.push(state),
      lastId: () => 'last-1',
    },
    blocked,
    {
      setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
      clearTimeout: (h) => clearTimeout(h as number),
      random: () => 0.5,
    },
    (url, protocols) => new FakeSocket(url, protocols) as unknown as WebSocket,
  );
  return { transport, frames, states, blocked };
}

beforeEach(() => {
  FakeSocket.all = [];
  vi.useFakeTimers();
  vi.stubGlobal('WebSocket', FakeSocket);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('SocketTransport', () => {
  it('uses the contract path and protocol, and sends the token only as a subprotocol', () => {
    expect(SOCKET_PATH).toBe(VISITOR_REALTIME_PATH);
    expect(SOCKET_PROTOCOL).toBe(VISITOR_REALTIME_PROTOCOL);
    const { transport } = build();
    transport.start();
    expect(FakeSocket.all[0]!.protocols).toEqual([SOCKET_PROTOCOL, 'token-1']);
    expect(FakeSocket.all[0]!.url).not.toContain('token');
  });

  it('resumes from the last id once open and goes live on ready', () => {
    const { transport, states, frames } = build();
    transport.start();
    const socket = FakeSocket.all[0]!;
    socket.onopen?.();
    expect(JSON.parse(socket.sent[0]!)).toEqual({ type: 'resume', lastId: 'last-1' });
    socket.serverSays({ type: 'message', id: 'a', data: {} });
    socket.serverSays({ type: 'ready' });
    expect(states.at(-1)).toBe('live');
    expect(frames).toHaveLength(2);
  });

  it('reconnects after a drop, and the reconnect resumes again', () => {
    const { transport } = build();
    transport.start();
    FakeSocket.all[0]!.onopen?.();
    FakeSocket.all[0]!.serverSays({ type: 'ready' });
    FakeSocket.all[0]!.close();
    vi.advanceTimersByTime(35_000);
    expect(FakeSocket.all).toHaveLength(2);
    FakeSocket.all[1]!.onopen?.();
    expect(JSON.parse(FakeSocket.all[1]!.sent[0]!).lastId).toBe('last-1');
  });

  it('gives up on sockets after two upgrades that never open, so polling takes over', () => {
    const { transport, blocked } = build();
    transport.start();
    FakeSocket.all[0]!.close();
    expect(blocked).not.toHaveBeenCalled();
    vi.advanceTimersByTime(35_000);
    FakeSocket.all[1]!.close();
    expect(blocked).toHaveBeenCalledOnce();
  });

  it('does not retry when the server ends the chat', () => {
    const { transport, states } = build();
    transport.start();
    FakeSocket.all[0]!.onopen?.();
    FakeSocket.all[0]!.onclose?.({ code: 4401 });
    vi.advanceTimersByTime(120_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(states.at(-1)).toBe('ended');
  });

  it('closes a socket that says nothing for a minute', () => {
    const { transport } = build();
    transport.start();
    FakeSocket.all[0]!.onopen?.();
    vi.advanceTimersByTime(61_000);
    vi.advanceTimersByTime(35_000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it('ignores frames it does not know and text that is not JSON', () => {
    expect(parseFrame('{"type":"from-the-future"}')).toBeUndefined();
    expect(parseFrame('not json')).toBeUndefined();
    expect(parseFrame('{"type":"typing","data":{"isTyping":true}}')).toMatchObject({
      type: 'typing',
    });
  });
});

describe('PollTransport', () => {
  it('asks again after each answer, from the last id it has', async () => {
    vi.useRealTimers();
    const asked: (string | undefined)[] = [];
    let lastId: string | undefined;
    const api = {
      poll: async (id: string | undefined) => {
        asked.push(id);
        if (asked.length === 1)
          return { ok: true, value: { frames: [{ type: 'message', id: 'm1', data: {} }] } };
        transport.stop();
        return { ok: true, value: { frames: [] } };
      },
    } as unknown as Api;
    const transport = new PollTransport(
      api,
      {
        frame: (frame) => (lastId = (frame as { id: string }).id),
        state: () => undefined,
        lastId: () => lastId,
      },
      () => undefined,
      () => undefined,
    );
    transport.start();
    await vi.waitFor(() => expect(asked).toEqual([undefined, 'm1']));
  });
});
