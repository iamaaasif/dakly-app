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

// The long-poll fallback: one request is held open until a frame arrives or 25 seconds pass.
// `pollId` names the server-side mailbox that keeps frames between two requests; without it the
// server opens a mailbox and replays from `lastId`. `reset` tells the client that frames may
// have been lost, so it reads its data again.
export const realtimePollRequestSchema = z.strictObject({
  pollId: z.uuid().optional(),
  lastId: z.uuid().optional(),
});
export type RealtimePollRequest = z.infer<typeof realtimePollRequestSchema>;
export type RealtimePollResponse = {
  pollId: string;
  reset: boolean;
  frames: RealtimeServerFrame[];
};
