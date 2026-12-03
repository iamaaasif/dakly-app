import {
  confirmOrderTool,
  createPaymentLinkTool,
  draftOrderTool,
  offerLowerPriceTool,
  saveCustomerDetailsTool,
  salesAgentTools,
  sendProductCardTool,
} from '@dakly/contracts/ai-agent-tools';
import type { LlmTool } from '@dakly/providers/llm/llm-driver';

import type { ShopRules } from './shop-rules';

const ALIAS_LIMIT = 3;

// The field names already say taka, so only the units that add something go to the model.
export const salesAgentLlmTools: readonly LlmTool[] = salesAgentTools.map((tool) => ({
  name: tool.name,
  input: tool.input,
  description: [
    tool.description,
    `Words customers use: ${tool.aliases.slice(0, ALIAS_LIMIT).join(', ')}.`,
    ...Object.entries(tool.units)
      .filter(([, unit]) => !unit.endsWith('converted from poisha'))
      .map(([field, unit]) => `${field}: ${unit}.`),
  ].join(' '),
}));

function channelOffers(toolName: string, channel: string | undefined) {
  if (toolName === saveCustomerDetailsTool.name) return channel === 'website';
  // WhatsApp sends the text only, so a card or photo the reply promised would never arrive.
  return !(channel === 'whatsapp' && toolName === sendProductCardTool.name);
}

export function salesAgentToolsFor(
  rules: Pick<ShopRules, 'showProducts' | 'takeOrders'>,
  canOffer = false,
  channel?: string,
): readonly LlmTool[] {
  return salesAgentLlmTools.filter((tool) => {
    if (!canOffer && tool.name === offerLowerPriceTool.name) return false;
    if (!rules.showProducts && tool.name === sendProductCardTool.name) return false;
    if (!channelOffers(tool.name, channel)) return false;
    if (
      !rules.takeOrders &&
      (tool.name === draftOrderTool.name ||
        tool.name === confirmOrderTool.name ||
        tool.name === createPaymentLinkTool.name)
    )
      return false;
    return true;
  });
}
