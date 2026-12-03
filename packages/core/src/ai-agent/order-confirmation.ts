import type { BuyerOrdersService } from '../orders/buyer-orders.service';

// Only a direct affirmative answer from the buyer authorizes confirmation.
const yes =
  /^[\s,.!]*(?:(?:আচ্ছা|আপু|ভাই|accha|achha|apu|bhai)[,\s]+)?(?:yes|yep|yeah|ok|okay|ji|jii|han|haan|hyan|hya|thik ache|thik achhe|হ্যাঁ|হ্যা|হাঁ|জি|ঠিক আছে|ঠিকাছে|ওকে)(?![\p{L}\p{M}])/u;
const affirmativeEnding =
  /^[,\s.!।]*(?:(?:please confirm|please send it|go ahead|send it|পাঠান|পাঠিয়ে দিন|দেরি করবেন না|pathan|pathiye din na|na bhai pathan)[\s.!।]*)?$/u;
const confirmOrder =
  /^\s*(?:(?:please )?confirm(?: it| (?:my|the|this) order)?|i confirm (?:the|this|my) order|confirmed|(?:order ta )?confirm koren|(?:অর্ডার(?:টা|টি)? )?কনফার্ম(?: করুন| করেন| করে দিন)?)\s*[.!।]*$/u;
// A standalone no or a refusal anywhere in the current burst leaves the order open.
const refusal =
  /^[\s.!]*(no|nah|na|না|নাহ)[\s.!]*$|\b(cancel|dont|don't|do not|lagbe na|nibo na|dorkar nai|not yet|not ready|still deciding)\b|বাতিল|লাগবে না|নিব না|নেব না|দরকার নেই|রাজি নই/u;

export function customerConfirms(texts: readonly string[]) {
  const normalized = texts.map((text) => text.normalize('NFKC').toLowerCase().trim());
  const latest = normalized.findLast(Boolean);
  if (!latest || normalized.some((text) => refusal.test(text))) return false;
  if (confirmOrder.test(latest)) return true;
  const start = yes.exec(latest);
  return Boolean(start && affirmativeEnding.test(latest.slice(start[0].length)));
}

export const OWN_ORDER_LIMIT = 5;

// An order is confirmed only on the customer's own yes, and never in the turn that drafted it.
export function isUnconfirmed(
  call: { name: string; argumentsJson: string },
  customerTexts: readonly string[],
  results: readonly { tool: string; result: object }[],
) {
  if (call.name !== 'confirm_order') return false;
  if (!customerConfirms(customerTexts)) return true;
  return results.some(({ tool, result }) => tool === 'draft_order' && 'orderNumber' in result);
}

// The model often says yes without the number it saw one message earlier and guesses one. When
// the number is none of this customer's orders and exactly one waits for a yes, that one is meant.
export async function orderToConfirm(
  orders: BuyerOrdersService,
  { storeId, contactId, orderNumber }: { storeId: string; contactId: string; orderNumber: number },
) {
  const own = await orders.list(storeId, contactId, OWN_ORDER_LIMIT);
  if (own.some(({ number }) => number === orderNumber)) return orderNumber;
  const waiting = own.filter(({ stage }) => stage === 'to_confirm');
  return waiting.length === 1 ? (waiting[0]?.number ?? orderNumber) : orderNumber;
}
