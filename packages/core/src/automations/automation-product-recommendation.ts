import { Inject, Injectable } from '@nestjs/common';

import { hasReplyLink, privateReplyProblem } from '@dakly/contracts/automations/comment-reply';
import { backInStockProductField } from '@dakly/contracts/automations/text';
import type { ProductResponse } from '@dakly/contracts/products';

import { BuyerOrdersService } from '../orders/buyer-orders.service';
import { AppError } from '../platform/errors/app-error';
import { ProductsService } from '../products/products.service';
import { RestockRequestsService } from '../products/restock-requests.service';

type Candidate = Pick<
  ProductResponse,
  'id' | 'name' | 'categoryId' | 'status' | 'isStockTracked' | 'stockStatus'
> & {
  variants: { available: number }[];
};

export function recommendationName(
  purchase: Pick<Candidate, 'id' | 'categoryId'>,
  candidates: readonly Candidate[],
) {
  if (!purchase.categoryId) return undefined;
  return candidates
    .filter((item) => item.categoryId === purchase.categoryId)
    .map((item) => offerName(item, purchase.id))
    .find(Boolean);
}

function offerName(item: Candidate, purchasedProductId: string): string | undefined {
  if (item.id === purchasedProductId || item.status !== 'active') return undefined;
  const available = item.isStockTracked
    ? item.variants.some((variant) => variant.available > 0)
    : item.stockStatus === 'in_stock' && item.variants.length > 0;
  if (!available) return undefined;
  return safeProductName(item.name);
}

function safeProductName(value: string | undefined): string | undefined {
  const name = value?.replace(/\s+/gu, ' ').trim();
  return name && !/\p{Sc}/u.test(name) && !privateReplyProblem(name) && !hasReplyLink(name)
    ? name
    : undefined;
}

const RECOMMENDED_PRODUCT = '{recommended_product}';
const BOUGHT_TOGETHER = '{bought_together_product}';

@Injectable()
export class AutomationProductRecommendation {
  constructor(
    @Inject(BuyerOrdersService) private readonly orders: BuyerOrdersService,
    @Inject(ProductsService) private readonly products: ProductsService,
    @Inject(RestockRequestsService) private readonly restock: RestockRequestsService,
  ) {}

  // Message fields this send uses, or the problem that stops the step before dispatch.
  async replacementsFor(
    storeId: string,
    contactId: string,
    texts: string[],
  ): Promise<{ problem: string } | { replacements: readonly (readonly [string, string])[] }> {
    const recommended = texts.some((text) => text.includes(RECOMMENDED_PRODUCT))
      ? await this.sameCategory(storeId, contactId)
      : '';
    if (recommended === undefined) return { problem: 'No in-stock product to recommend' };
    const boughtTogether = texts.some((text) => text.includes(BOUGHT_TOGETHER))
      ? await this.boughtTogether(storeId, contactId)
      : '';
    if (boughtTogether === undefined) return { problem: 'No in-stock product bought together' };
    const backInStock = texts.some((text) => text.includes(backInStockProductField))
      ? safeProductName(await this.restock.latestAvailableWaitingProductName(storeId, contactId))
      : '';
    if (backInStock === undefined) return { problem: 'No waiting-list product is back in stock' };
    return {
      replacements: [
        [RECOMMENDED_PRODUCT, recommended],
        [BOUGHT_TOGETHER, boughtTogether],
        [backInStockProductField, backInStock],
      ] as const,
    };
  }

  async sameCategory(storeId: string, contactId: string): Promise<string | undefined> {
    const item = await this.orders.lastDeliveredItem(storeId, contactId);
    if (!item) return undefined;
    const [productId] = await this.products.productIdsOfVariants(storeId, [item.variantId]);
    if (!productId) return undefined;
    try {
      const product = await this.products.getById(storeId, productId);
      if (!product.categoryId) return undefined;
      const page = await this.products.list(storeId, { categoryId: product.categoryId, limit: 50 });
      return recommendationName(product, page.items);
    } catch (error) {
      if (error instanceof AppError && error.code === 'PRODUCT_NOT_FOUND') return undefined;
      throw error;
    }
  }

  async boughtTogether(storeId: string, contactId: string): Promise<string | undefined> {
    const item = await this.orders.lastDeliveredItem(storeId, contactId);
    if (!item) return undefined;
    const [purchasedProductId] = await this.products.productIdsOfVariants(storeId, [
      item.variantId,
    ]);
    if (!purchasedProductId) return undefined;
    const variants = await this.orders.coPurchasedVariants(storeId, item.variantId);
    const considered = new Set([purchasedProductId]);
    for (const variantId of variants) {
      const [id] = await this.products.productIdsOfVariants(storeId, [variantId]);
      if (!id || considered.has(id)) continue;
      considered.add(id);
      try {
        const name = offerName(await this.products.getById(storeId, id), purchasedProductId);
        if (name) return name;
      } catch (error) {
        if (!(error instanceof AppError && error.code === 'PRODUCT_NOT_FOUND')) throw error;
      }
    }
    return undefined;
  }
}
