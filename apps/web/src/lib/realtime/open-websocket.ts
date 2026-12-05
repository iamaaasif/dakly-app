import type { RealtimeServerFrame } from '@dakly/contracts/realtime';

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
    const handle = (frame: RealtimeServerFrame) => {
      if (frame.type === 'ready') {
        isOpen = true;
        emit({ type: 'open' });
      } else if (frame.type !== 'heartbeat') emit({ type: 'frame', frame });
    };
    // Frames waiting for the schema keep their order: a ready or heartbeat frame behind them waits too.
    let waiting = 0;
    socket.onmessage = (message: MessageEvent<unknown>) => {
      if (isStopped) return;
      watch();
      const json = parseJson(message.data);
      if (json === undefined) return;
      const type = typeof json === 'object' && json !== null && 'type' in json ? json.type : null;
      if (waiting === 0 && (type === 'ready' || type === 'heartbeat')) return handle({ type });
      waiting++;
      void loadFrameSchema().then((schema) => {
        waiting--;
        if (isStopped) return;
        const parsed = schema.safeParse(json);
        if (parsed.success) handle(parsed.data);
      });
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

// Ready and heartbeat frames carry nothing to check, so the schema, and zod with it, loads only
// when the first notification or inbox frame arrives, not during start-up.
function loadFrameSchema() {
  return import('@dakly/contracts/realtime').then((module) => module.realtimeServerFrameSchema);
}

function parseJson(data: unknown): unknown {
  if (typeof data !== 'string') return undefined;
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}
