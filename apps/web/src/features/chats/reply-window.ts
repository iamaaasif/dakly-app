import type { ConversationResponse } from '@dakly/contracts/chats';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
// Meta's Human Agent tag lets staff reply for seven days after the customer's last message.
const HUMAN_AGENT_MS = 6 * 24 * HOUR_MS;

export type ReplyWindow =
  | { state: 'open'; label: string }
  | { state: 'human-agent'; label: string }
  | { state: 'closed'; label: string }
  // WhatsApp after 24 hours: only an approved template can start the chat again.
  | { state: 'template-only'; label: string };

export function replyWindow(
  conversation: Pick<ConversationResponse, 'channel' | 'windowExpiresAt'>,
  now = Date.now(),
): ReplyWindow {
  const expires = conversation.windowExpiresAt ? Date.parse(conversation.windowExpiresAt) : null;
  const whatsapp = conversation.channel === 'whatsapp';
  if (whatsapp && (expires === null || expires <= now))
    return {
      state: 'template-only',
      label: 'The 24-hour window is over. Send an approved template to start the chat again',
    };
  if (expires === null) return { state: 'closed', label: 'Reply window closed' };
  const left = expires - now;
  if (left > 0) {
    const hours = Math.ceil(left / HOUR_MS);
    return { state: 'open', label: `Reply within ${hours} h` };
  }
  if (-left < HUMAN_AGENT_MS && !whatsapp) {
    const days = Math.ceil((HUMAN_AGENT_MS + left) / DAY_MS);
    return {
      state: 'human-agent',
      label: `Human-agent reply window: ${days}d left`,
    };
  }
  return {
    state: 'closed',
    label: 'Reply window closed. The customer must write again before you can reply',
  };
}
