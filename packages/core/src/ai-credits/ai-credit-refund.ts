import type { AiTopUpRefundBlock } from '@dakly/contracts/ai-credits';

const DAY_MS = 24 * 60 * 60 * 1000;

// The first rule that stops a refund, or null when staff may refund. Used by the admin screen and
// by the refund itself, so staff see the same reason the server enforces.
export function aiTopUpRefundBlock(input: {
  purchase: { grantedAt: Date | null; refundedAt: Date | null };
  config: { isEnabled: boolean; windowDays: number };
  isUsed: boolean;
  now: Date;
}): AiTopUpRefundBlock | null {
  const { purchase, config } = input;
  if (!purchase.grantedAt) return 'not_granted';
  if (purchase.refundedAt) return 'already_refunded';
  if (!config.isEnabled) return 'refunds_off';
  if (input.now.getTime() - purchase.grantedAt.getTime() > config.windowDays * DAY_MS)
    return 'window_closed';
  if (input.isUsed) return 'credits_used';
  return null;
}
