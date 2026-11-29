import type { RealtimePollResponse } from '@dakly/contracts/realtime';
import { ApiError } from '@dakly/ui/api-client';

import { apiPost } from '../api-client';
import type { OpenTransport, TransportEvent } from './realtime-transport';

type PollRequest = typeof apiPost<RealtimePollResponse>;

// Repeats `POST /realtime/poll`, which the server holds open until something arrives. The first
// answer comes at once with the poll id and anything missed after `lastId`.
export function openLongPoll(
  contextTag: string | undefined,
  poll: PollRequest = apiPost,
): OpenTransport {
  return (initialId, emit) => {
    const abort = new AbortController();
    let lastId = initialId;
    let pollId: string | undefined;
    let isOpen = false;
    const receive = (response: RealtimePollResponse) => {
      pollId = response.pollId;
      if (response.reset) emit({ type: 'reset' });
      for (const frame of response.frames) {
        if (frame.type === 'notification') lastId = frame.id;
        if (frame.type === 'notification' || frame.type === 'inbox') emit({ type: 'frame', frame });
      }
      if (!isOpen) emit({ type: 'open' });
      isOpen = true;
    };
    void (async () => {
      while (!abort.signal.aborted) {
        try {
          receive(
            await poll(
              '/realtime/poll',
              { ...(pollId && { pollId }), ...(lastId && { lastId }) },
              { signal: abort.signal, contextTag },
            ),
          );
        } catch (error) {
          if (!abort.signal.aborted) emit(closed(error, isOpen));
          return;
        }
      }
    })();
    return () => abort.abort();
  };
}

function closed(error: unknown, isOpen: boolean): TransportEvent {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403))
    return { type: 'closed', reason: 'ended' };
  return { type: 'closed', reason: isOpen ? 'dropped' : 'failed' };
}
