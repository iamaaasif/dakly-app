import { describe, expect, it } from 'vitest';

import { ChatState } from './chat-state';

const server = (
  id: string,
  from: 'visitor' | 'shop',
  text: string,
  createdAt = '2026-11-29T06:00:00Z',
) => ({
  id,
  from,
  text,
  createdAt,
});

describe('ChatState', () => {
  it('keeps one copy of a message that arrives from history and again from the socket', () => {
    const chat = new ChatState();
    expect(chat.receive(server('a', 'shop', 'hello'))).toBe(true);
    expect(chat.receive(server('a', 'shop', 'hello'))).toBe(false);
    expect(chat.messages).toHaveLength(1);
  });

  it('replaces a waiting message with the server copy of the same text', () => {
    const chat = new ChatState();
    chat.addOwn('c1', 'দাম কত?', new Date());
    chat.receive(server('b', 'visitor', 'দাম কত?'));
    expect(chat.messages).toMatchObject([{ id: 'b', clientId: 'c1', status: 'sent' }]);
  });

  it('orders by server id and keeps waiting messages last', () => {
    const chat = new ChatState();
    chat.addOwn('c1', 'waiting', new Date());
    chat.receive(server('b', 'shop', 'second'));
    chat.receive(server('a', 'shop', 'first'));
    chat.sort();
    expect(chat.messages.map((message) => message.text)).toEqual(['first', 'second', 'waiting']);
    expect(chat.lastId).toBe('b');
  });

  it('marks the last visitor message the shop has seen', () => {
    const chat = new ChatState();
    chat.receive(server('a', 'visitor', 'one', '2026-11-29T06:00:00Z'));
    chat.receive(server('b', 'visitor', 'two', '2026-11-29T06:05:00Z'));
    chat.markSeen('2026-11-29T06:01:00Z');
    expect(chat.lastSeenIndex).toBe(0);
    chat.markSeen('2026-11-29T06:10:00Z');
    expect(chat.lastSeenIndex).toBe(1);
  });

  it('lists failed messages for a retry when the network is back', () => {
    const chat = new ChatState();
    chat.addOwn('c1', 'x', new Date());
    chat.mark('c1', 'failed');
    expect(chat.failedMessages().map((message) => message.clientId)).toEqual(['c1']);
  });
});
