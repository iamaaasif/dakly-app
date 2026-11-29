import { describe, expect, it } from 'vitest';

import type { RealtimePollResponse } from '@dakly/contracts/realtime';
import { ApiError } from '@dakly/ui/api-client';

import { openLongPoll } from './open-long-poll';
import type { TransportEvent } from './realtime-transport';

const ROW = '01930b4e-7c1a-7000-8000-000000000001';
const CHAT = '01930b4e-7c1a-7000-8000-0000000000c1';
const POLL = '01930b4e-7c1a-7000-8000-0000000000a1';
const row = (id: string): RealtimePollResponse['frames'][number] => ({
  type: 'notification',
  id,
  data: { id } as never,
});

// Each call to the fake waits for the test to answer it, as a held request does.
function setup(lastId?: string) {
  const requests: { body: unknown; answer: (value: RealtimePollResponse | Error) => void }[] = [];
  const events: TransportEvent[] = [];
  const poll = ((_path: string, body: unknown) =>
    new Promise<RealtimePollResponse>((resolve, reject) =>
      requests.push({
        body,
        answer: (value) => (value instanceof Error ? reject(value) : resolve(value)),
      }),
    )) as never;
  const stop = openLongPoll('tag', poll)(lastId, (event) => events.push(event));
  const next = async () => {
    for (let tries = 0; tries < 20 && !requests.length; tries++) await Promise.resolve();
    return requests.shift()!;
  };
  return { events, stop, next };
}

describe('openLongPoll', () => {
  it('opens after the first answer, replayed rows first, then polls again with the poll id', async () => {
    const { events, next } = setup(ROW);
    const first = await next();
    expect(first.body).toEqual({ lastId: ROW });
    first.answer({ pollId: POLL, reset: false, frames: [row(ROW)] });
    const second = await next();
    expect(second.body).toEqual({ pollId: POLL, lastId: ROW });
    expect(events.map((event) => event.type)).toEqual(['frame', 'open']);
  });

  it('passes inbox frames on and opens on an answer with no frames', async () => {
    const { events, next } = setup();
    (await next()).answer({ pollId: POLL, reset: false, frames: [] });
    (await next()).answer({
      pollId: POLL,
      reset: false,
      frames: [{ type: 'inbox', data: { conversationId: CHAT } }],
    });
    await next();
    expect(events).toEqual([
      { type: 'open' },
      { type: 'frame', frame: { type: 'inbox', data: { conversationId: CHAT } } },
    ]);
  });

  it('reports reset before the frames of the same answer', async () => {
    const { events, next } = setup();
    (await next()).answer({ pollId: POLL, reset: true, frames: [row(ROW)] });
    await next();
    expect(events.map((event) => event.type)).toEqual(['reset', 'frame', 'open']);
  });

  it('reports failed before it opened and dropped after, and ended for 401 or 403', async () => {
    const failed = setup();
    (await failed.next()).answer(new ApiError('UNAVAILABLE', 'down', undefined, 502));
    await Promise.resolve();
    await Promise.resolve();
    expect(failed.events).toEqual([{ type: 'closed', reason: 'failed' }]);

    const dropped = setup();
    (await dropped.next()).answer({ pollId: POLL, reset: false, frames: [] });
    (await dropped.next()).answer(new ApiError('UNAVAILABLE', 'down', undefined, 502));
    await Promise.resolve();
    await Promise.resolve();
    expect(dropped.events.at(-1)).toEqual({ type: 'closed', reason: 'dropped' });

    for (const status of [401, 403]) {
      const ended = setup();
      (await ended.next()).answer(new ApiError('AUTH_REQUIRED', 'sign in', undefined, status));
      await Promise.resolve();
      await Promise.resolve();
      expect(ended.events).toEqual([{ type: 'closed', reason: 'ended' }]);
    }
  });

  it('says nothing after it is stopped', async () => {
    const { events, stop, next } = setup();
    const request = await next();
    stop();
    request.answer(new Error('aborted'));
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toEqual([]);
  });
});
