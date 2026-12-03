import { formatMoney } from '@dakly/contracts/money';

import { replyLocale } from './decline-reply';
import type { ShopRules } from './shop-rules';

export function paymentLinkReply(
  { tool, result }: { tool: string; result: object },
  language: ShopRules['replyLanguage'],
  customerTexts: readonly string[],
) {
  if (
    tool !== 'create_payment_link' ||
    !('paymentUrl' in result) ||
    typeof result.paymentUrl !== 'string' ||
    !('amountTaka' in result) ||
    typeof result.amountTaka !== 'number'
  )
    return undefined;
  const amount = formatMoney(Math.round(result.amountTaka * 100));
  const text = {
    bn: `ডেলিভারি অগ্রিম ${amount} নগদে দিতে পারবেন।`,
    banglish: `Delivery advance ${amount} Nagad diye pay korte parben.`,
    en: `You can pay the ${amount} delivery advance with Nagad.`,
  }[replyLocale(language, customerTexts)];
  return `${text}\n${result.paymentUrl}`;
}
