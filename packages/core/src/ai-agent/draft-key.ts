import { createHash } from 'node:crypto';

import type { draftOrderTool } from '@dakly/contracts/ai-agent-tools';

// The same chat and the same details give the same key, so a retried job or a repeated model call
// returns the order it already made.
export function draftKey(
  conversationId: string,
  input: ReturnType<typeof draftOrderTool.input.parse>,
  areaId: number,
) {
  const items = input.items.map(({ variantId, quantity }) => `${variantId}x${quantity}`).sort();
  const details = [...items, input.phone, input.address, areaId].join('|');
  return `ai-order:${conversationId}:${createHash('sha256').update(details).digest('hex').slice(0, 32)}`;
}
