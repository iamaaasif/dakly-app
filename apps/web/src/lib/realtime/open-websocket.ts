import { realtimeServerFrameSchema } from '@dakly/contracts/realtime';

import type { OpenTransport } from './realtime-transport';

// The server sends a heartbeat every 25 seconds. A browser cannot see protocol pings, so silence
// for this long means the connection is dead even though the browser has not noticed.
export const SILENCE_LIMIT_MS = 60_000;
const SESSION_ENDED_CODE = 4401;
const NORMAL_CLOSE_CODE = 1000;

type SocketLike = Pick<WebSocket, 'send' | 'close' | 'onopen' | 'onmessage' | 'onclose'>;

export function openWebSocket(
  url: string,
  createSocket: (url: string) => SocketLike = (target) => new WebSocket(target),
): OpenTransport {
  return (lastId, emit) => {
    const socket = createSocket(url);
    let isOpen = false;
    let isStopped = false;
    let silence: ReturnType<typeof setTimeout> | undefined;
    const finish = (reason: 'failed' | 'dropped' | 'ended') => {
      if (isStopped) return;
      isStopped = true;
      clearTimeout(silence);
      socket.close(NORMAL_CLOSE_CODE);
      emit({ type: 'closed', reason });
    };
    const watch = () => {
      clearTimeout(silence);
      silence = setTimeout(() => finish(isOpen ? 'dropped' : 'failed'), SILENCE_LIMIT_MS);
    };
    socket.onopen = () => {
      // The server holds live frames until it gets this, so replayed rows go out first.
      socket.send(JSON.stringify({ type: 'resume', ...(lastId && { lastId }) }));
      watch();
    };
    socket.onmessage = (message: MessageEvent<unknown>) => {
      if (isStopped) return;
      watch();
      const frame = parse(message.data);
      if (!frame) return;
      if (frame.type === 'ready') {
        isOpen = true;
        emit({ type: 'open' });
      } else if (frame.type !== 'heartbeat') emit({ type: 'frame', frame });
    };
    socket.onclose = (event: CloseEvent) => {
      if (event.code === SESSION_ENDED_CODE) finish('ended');
      else finish(isOpen ? 'dropped' : 'failed');
    };
    watch();
    return () => {
      isStopped = true;
      clearTimeout(silence);
      socket.onopen = socket.onmessage = socket.onclose = null;
      socket.close(NORMAL_CLOSE_CODE);
    };
  };
}

function parse(data: unknown) {
  if (typeof data !== 'string') return undefined;
  try {
    const parsed = realtimeServerFrameSchema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
