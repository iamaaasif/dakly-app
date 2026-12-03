import { createPaymentLinkTool } from '@dakly/contracts/ai-agent-tools';
import { toAsciiDigits } from '@dakly/contracts/digits';

const link = /\blink\b|লিংক|লিঙ্ক/iu;
const payment = /\b(?:payment|pay|nagad|advance)\b|পেমেন্ট|নগদ|অগ্রিম/iu;
const request =
  /\b(?:send|give|share|need|want|din|den|dao|dib[ae]n|pathan|chai|lagbe)\b|দিন|দেন|পাঠান|পাঠাবেন|চাই|লাগবে/iu;
const negative = /\b(?:no|not|never|don't|dont|na)\b|(?:^|\s)না(?:$|\s|[.!?])/iu;

const orderReference =
  /(?:\border(?:\s+(?:number|no\.?))?|অর্ডার(?:\s+নম্বর)?)\s*#?\s*(\d+)|#(\d+)|(\d+)\s*(?:নম্বর(?:ের)?\s*)?অর্ডার/giu;

export function paymentLinkAuthorized(
  call: { name: string; argumentsJson: string },
  latest: string | undefined,
  results: readonly { tool: string; result: object }[],
) {
  if (call.name !== createPaymentLinkTool.name) return false;
  try {
    const { orderNumber } = createPaymentLinkTool.input.parse(JSON.parse(call.argumentsJson));
    if (latest && link.test(latest) && payment.test(latest) && request.test(latest)) {
      if (negative.test(latest)) return false;
      const references = [...toAsciiDigits(latest).matchAll(orderReference)].map(
        ([, afterOrder, afterHash, beforeOrder]) => Number(afterOrder ?? afterHash ?? beforeOrder),
      );
      if (references.length) return references.every((number) => number === orderNumber);
      return results.some(({ tool, result }) => {
        if (
          tool !== 'get_my_orders' ||
          !('orders' in result) ||
          !Array.isArray(result.orders) ||
          result.orders.length !== 1
        )
          return false;
        return result.orders[0]?.orderNumber === orderNumber;
      });
    }
    return results.some(
      ({ tool, result }) =>
        tool === 'confirm_order' &&
        'error' in result &&
        result.error === 'ORDER_ADVANCE_REQUIRED' &&
        'orderNumber' in result &&
        result.orderNumber === orderNumber,
    );
  } catch {
    return false;
  }
}
