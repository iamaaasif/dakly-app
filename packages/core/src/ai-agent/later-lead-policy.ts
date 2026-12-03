import type { AgentAbilities } from '@dakly/contracts/ai-agent-settings';
import type { ChatClassification } from '@dakly/contracts/chat-classification';
import { formatMoney } from '@dakly/contracts/money';

import { HOUR_MS } from '../platform/time';
import type { ProductsService } from '../products/products.service';

type Product = Awaited<ReturnType<ProductsService['getForChat']>>;
type FollowUpProduct = Pick<Product, 'isStockTracked' | 'stockStatus'> & {
  variants: readonly Pick<Product['variants'][number], 'available' | 'pricePoisha'>[];
};

export function leadFollowUpAt(receivedAt: Date) {
  return new Date(receivedAt.getTime() + 22 * HOUR_MS);
}

export function leadTemperature(
  intent: ChatClassification['intent'] | undefined,
  confidence: ChatClassification['confidence'] | undefined,
  setting: AgentAbilities['followUp'],
) {
  if (confidence !== 'high' || setting === 'off') return;
  if (intent === 'buy_later') return 'hot';
  if (intent === 'consider_later' && setting === 'hot_and_warm') return 'warm';
}

export function followUpPrice(product: FollowUpProduct | undefined) {
  if (
    !product ||
    (!product.isStockTracked && product.stockStatus !== 'in_stock') ||
    !product.variants.length
  )
    return;
  // Without a saved variant, we cannot assume the customer wanted one of the sizes still left.
  const unavailable = product.variants.some(
    (variant) => variant.pricePoisha <= 0 || (product.isStockTracked && variant.available <= 0),
  );
  if (unavailable) return;
  const prices = new Set(product.variants.map((variant) => variant.pricePoisha));
  return prices.size === 1 ? product.variants[0]?.pricePoisha : null;
}

export function followUpText(
  product: FollowUpProduct | undefined,
  language: ChatClassification['language'],
) {
  const pricePoisha = followUpPrice(product);
  if (pricePoisha === undefined) return;
  const price = pricePoisha !== null ? formatMoney(pricePoisha) : undefined;
  if (language === 'en')
    return [
      'Are you still interested in the item we discussed?',
      price && `The current price is ${price}.`,
      'Reply here if you have a question.',
    ]
      .filter(Boolean)
      .join(' ');
  return [
    'আগে যে পণ্যটি নিয়ে কথা হয়েছিল, সেটিতে কি এখনও আগ্রহ আছে?',
    price && `এখনকার দাম ${price}।`,
    'কোনো প্রশ্ন থাকলে এখানে জানাবেন।',
  ]
    .filter(Boolean)
    .join(' ');
}
