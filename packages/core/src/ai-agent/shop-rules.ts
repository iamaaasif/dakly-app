import { z } from 'zod';

import type { replyLanguages } from '@dakly/contracts/ai';
import {
  agentAbilitiesSchema,
  defaultAgentAbilities,
  defaultHandoverRules,
  handoverRulesSchema,
  type AgentAbilities,
  type HandoverRules,
} from '@dakly/contracts/ai-agent-settings';
import type { handoverReasons } from '@dakly/contracts/chats';

import { summaryOf } from './shop-block';

type Reason = (typeof handoverReasons)[number];

// What the owner saved on the AI agent screen that changes how a chat reply is written.
export type ShopRules = {
  replyLanguage: (typeof replyLanguages)[number];
  extraRules: string | null;
  handover: HandoverRules;
  showProducts: AgentAbilities['showProducts'];
  takeOrders: AgentAbilities['takeOrders'];
  confirmOrders: AgentAbilities['confirmOrders'];
  suggestAddOns: AgentAbilities['suggestAddOns'];
};

export const defaultShopRules: ShopRules = {
  replyLanguage: 'match_customer',
  extraRules: null,
  handover: defaultHandoverRules,
  showProducts: defaultAgentAbilities.showProducts,
  takeOrders: defaultAgentAbilities.takeOrders,
  confirmOrders: defaultAgentAbilities.confirmOrders,
  suggestAddOns: defaultAgentAbilities.suggestAddOns,
};

// Older saves can hold keys the screen no longer has; they are dropped, not an error.
const savedHandoverRules = z.object(handoverRulesSchema.shape).partial();

// A shop that never saved a switch gets its default, so a new switch never changes an old shop.
export function shopRulesFrom(settings: {
  abilities: unknown;
  handoverRules: unknown;
  replyLanguage?: ShopRules['replyLanguage'];
  extraRules?: string | null;
}): ShopRules {
  const abilities = agentAbilitiesSchema.partial().parse(settings.abilities);
  return {
    replyLanguage: settings.replyLanguage ?? defaultShopRules.replyLanguage,
    extraRules: settings.extraRules?.trim() || null,
    handover: {
      ...defaultHandoverRules,
      ...savedHandoverRules.parse(settings.handoverRules),
    },
    showProducts: abilities.showProducts ?? defaultShopRules.showProducts,
    takeOrders: abilities.takeOrders ?? defaultShopRules.takeOrders,
    confirmOrders: abilities.confirmOrders ?? defaultShopRules.confirmOrders,
    suggestAddOns: abilities.suggestAddOns ?? defaultShopRules.suggestAddOns,
  };
}

// Goes right after the shop block, which is stable per shop, so the prompt cache still holds.
// The owner's text is JSON, with "<" escaped so it cannot close the block.
export function shopRulesBlock(rules: ShopRules) {
  const { replyLanguage, extraRules, showProducts, takeOrders, confirmOrders, suggestAddOns } =
    rules;
  const json = JSON.stringify({
    replyLanguage,
    extraRules,
    showProducts,
    takeOrders,
    confirmOrders,
    suggestAddOns,
    handsOverRefunds: rules.handover.refundsAndExchanges,
    handsOverDamaged: rules.handover.damagedOrWrong,
  }).replace(/</g, '\\u003c');
  return `<shop_rules>${json}</shop_rules>`;
}

// A tool the owner switched off is refused here, whatever the model asks for.
export type ToolRefusal =
  { kind: 'handover'; reason: Reason } | { kind: 'error'; result: { error: string; note: string } };

export function refuseToolCall(
  rules: ShopRules,
  call: { name: string; argumentsJson: string },
  earlierResults: readonly unknown[] = [],
): ToolRefusal | undefined {
  if (call.name === 'send_product_card' && !rules.showProducts)
    return error('SHOW_PRODUCTS_OFF', 'Do not send a card. Describe the product in words.');
  if (isOrderToolOff(rules, call.name)) return { kind: 'handover', reason: 'ready_to_buy' };
  if (call.name === 'offer_lower_price' && rules.handover.discounts)
    return { kind: 'handover', reason: 'discount' };
  const unchecked = refuseUncheckedDiscountHandOver(call, earlierResults);
  if (unchecked) return unchecked;
  return call.name === 'hand_over' && answersItself(rules, call.argumentsJson)
    ? error(
        'HANDOVER_OFF',
        'This shop answers this itself. Call search_knowledge for its policy and answer from that.',
      )
    : undefined;
}

// The system hands over a refused repeat ask before the model runs, so a model hand-over for
// discount comes on a first ask: it gets one note to answer with the fixed price, then goes through.
function refuseUncheckedDiscountHandOver(
  call: { name: string; argumentsJson: string },
  earlierResults: readonly unknown[],
) {
  if (call.name !== 'hand_over' || handOverReasonOf(call.argumentsJson) !== 'discount') return;
  if (JSON.stringify(earlierResults).includes(discountCheckCode)) return;
  return error(
    discountCheckCode,
    'This ask has not been refused yet: say the price is fixed and give it from the tools, and keep helping. Call hand_over with discount again only if the chat shows the shop already refused.',
  );
}

function isOrderToolOff(rules: ShopRules, tool: string) {
  if (tool === 'draft_order') return !rules.takeOrders;
  return tool === 'confirm_order' && !(rules.takeOrders && rules.confirmOrders);
}

function answersItself(rules: ShopRules, argumentsJson: string) {
  const reason = handOverReasonOf(argumentsJson);
  return (
    (reason === 'refund' && !rules.handover.refundsAndExchanges) ||
    (reason === 'complaint' && !rules.handover.damagedOrWrong)
  );
}

const discountCheckCode = 'DISCOUNT_ASK_CHECK';

const error = (code: string, note: string): ToolRefusal => ({
  kind: 'error',
  result: { error: code, note },
});

function handOverReasonOf(argumentsJson: string) {
  try {
    return (JSON.parse(argumentsJson) as { reason?: unknown }).reason;
  } catch {
    return undefined;
  }
}

export function toolHandover(
  name: string,
  result: object,
): { handover: Reason; summary?: string } | undefined {
  if (name === 'hand_over' && 'reason' in result)
    return { handover: result.reason as Reason, summary: summaryOf(result) };
  if (name === 'offer_lower_price' && 'kind' in result && result.kind === 'handover')
    return { handover: 'discount' };
  return undefined;
}
