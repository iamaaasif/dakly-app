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
  followUp: AgentAbilities['followUp'];
};

export const defaultShopRules: ShopRules = {
  replyLanguage: 'match_customer',
  extraRules: null,
  handover: defaultHandoverRules,
  showProducts: defaultAgentAbilities.showProducts,
  takeOrders: defaultAgentAbilities.takeOrders,
  confirmOrders: defaultAgentAbilities.confirmOrders,
  suggestAddOns: defaultAgentAbilities.suggestAddOns,
  followUp: defaultAgentAbilities.followUp,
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
    followUp: abilities.followUp ?? defaultShopRules.followUp,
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
  const wasted =
    refusePaymentTool(rules, call, earlierResults) ?? refuseWastedCall(rules, call, earlierResults);
  if (wasted) return wasted;
  return defaultHandoverRefusal(rules, call);
}

function defaultHandoverRefusal(rules: ShopRules, call: { name: string; argumentsJson: string }) {
  return call.name === 'hand_over' && answersItself(rules, call.argumentsJson)
    ? error(
        'HANDOVER_OFF',
        'This shop answers this itself. Call search_knowledge for its policy and answer from that.',
      )
    : undefined;
}

function refusePaymentTool(
  rules: ShopRules,
  call: { name: string; argumentsJson: string },
  earlierResults: readonly unknown[],
) {
  if (call.name === 'create_payment_link' && !rules.takeOrders)
    return error('ORDERS_OFF', 'Say the payment link is unavailable and keep helping.');
  if (call.name !== 'hand_over' || handOverReasonOf(call.argumentsJson) !== 'ready_to_buy') return;
  if (
    earlierResults.some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        'tool' in entry &&
        entry.tool === 'create_payment_link',
    )
  )
    return error('KEEP_HELPING', 'Answer the payment question and keep helping with the order.');
}

function refuseWastedCall(
  rules: ShopRules,
  call: { name: string; argumentsJson: string },
  earlierResults: readonly unknown[],
) {
  if (repeatsBrowsedProduct(call, earlierResults))
    return error(
      'ALREADY_BROWSED',
      'browse_products already returned this product with its id. Use that result: send_product_card for up to three products and write the reply.',
    );
  return refuseUncheckedHandOver(rules, call, earlierResults);
}

// The system hands over a refused repeat ask before the model runs, so a model hand-over for
// discount comes on a first ask. A ready_to_buy hand-over while orders are on usually follows a
// tool error the model could work around. Either gets one note, then goes through.
function refuseUncheckedHandOver(
  rules: ShopRules,
  call: { name: string; argumentsJson: string },
  earlierResults: readonly unknown[],
) {
  if (call.name !== 'hand_over' || JSON.stringify(earlierResults).includes(handOverCheckCode))
    return;
  const reason = handOverReasonOf(call.argumentsJson);
  if (reason === 'discount')
    return error(
      handOverCheckCode,
      'This ask has not been refused yet: say the price is fixed and give it from the tools, and keep helping. Call hand_over with discount again only if the chat shows the shop already refused.',
    );
  if (reason === 'ready_to_buy' && rules.takeOrders)
    return error(
      handOverCheckCode,
      'This shop takes orders in chat. If no order summary is waiting for a yes, look up the product with search_products and call draft_order, then show the summary. Call hand_over with ready_to_buy again only if that fails.',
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

const handOverCheckCode = 'HANDOVER_CHECK';

// After browse_products the model sometimes looks each product up again by name, which costs
// rounds and adds nothing. Only a query equal to a listed name is refused: a type such as "panjabi"
// may still find products the browse did not list.
function repeatsBrowsedProduct(
  call: { name: string; argumentsJson: string },
  earlierResults: readonly unknown[],
) {
  if (call.name !== 'search_products') return false;
  const query = searchQueryOf(call.argumentsJson)?.trim().toLowerCase();
  if (!query) return false;
  return earlierResults.some((entry) => {
    const result = entry && typeof entry === 'object' && 'result' in entry ? entry.result : entry;
    if (!result || typeof result !== 'object' || !('categories' in result)) return false;
    const products = 'products' in result && Array.isArray(result.products) ? result.products : [];
    return products.some((product: { name?: unknown }) => {
      const name = typeof product.name === 'string' ? product.name.trim().toLowerCase() : '';
      return name === query;
    });
  });
}

function searchQueryOf(argumentsJson: string) {
  try {
    const { query } = JSON.parse(argumentsJson) as { query?: unknown };
    return typeof query === 'string' ? query : undefined;
  } catch {
    return undefined;
  }
}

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
