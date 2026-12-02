import { z } from 'zod';

import type { NotificationResponse } from './notifications';

// The socket's frames, as ADR 0013 describes them. A notification frame carries the row id so a
// reconnecting client can ask for what it missed; an inbox frame is only a signal and has no id.
// The browser parses what it receives, so a frame from a newer server never breaks an older tab.
export const realtimeServerFrameSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('heartbeat') }),
  z.object({
    type: z.literal('notification'),
    id: z.uuid(),
    data: z.custom<NotificationResponse>(
      (value) => typeof value === 'object' && value !== null && 'id' in value,
    ),
  }),
  z.object({ type: z.literal('inbox'), data: z.object({ conversationId: z.uuid() }) }),
]);
export type RealtimeServerFrame = z.infer<typeof realtimeServerFrameSchema>;

export const realtimeClientFrameSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('resume'), lastId: z.uuid().optional() }),
  // A staff member typing in a website chat, shown to the visitor. Sent after `resume`.
  z.strictObject({
    type: z.literal('typing'),
    conversationId: z.uuid(),
    isTyping: z.boolean(),
  }),
]);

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
