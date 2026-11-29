import type { RealtimeServerFrame } from '@dakly/contracts/realtime';

export type LiveFrame = Extract<RealtimeServerFrame, { type: 'notification' | 'inbox' }>;

// What a transport tells the client. `open` comes once the server has replayed what the client
// missed, so frames that follow are live. `ended` means the session is over and retrying is useless.
export type TransportEvent =
  | { type: 'open' }
  | { type: 'frame'; frame: LiveFrame }
  | { type: 'reset' }
  | { type: 'closed'; reason: 'failed' | 'dropped' | 'ended' };

// Starts one connection and returns the function that stops it. A transport never reconnects; the
// client decides when to try again.
export type OpenTransport = (
  lastId: string | undefined,
  emit: (event: TransportEvent) => void,
) => () => void;
