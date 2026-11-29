import { z } from 'zod';

import type { NotificationResponse } from './notifications';

// The socket's frames, as ADR 0013 describes them. A notification frame carries the row id so a
// reconnecting client can ask for what it missed; an inbox frame is only a signal and has no id.
export type RealtimeServerFrame =
  | { type: 'ready' }
  | { type: 'heartbeat' }
  | { type: 'notification'; id: string; data: NotificationResponse }
  | { type: 'inbox'; data: { conversationId: string } };

export const realtimeClientFrameSchema = z.strictObject({
  type: z.literal('resume'),
  lastId: z.uuid().optional(),
});

export type RealtimeClientFrame = z.infer<typeof realtimeClientFrameSchema>;
export const REALTIME_MAX_FRAME_BYTES = 4096;
export const REALTIME_PATH = '/realtime';
