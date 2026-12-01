import { adProducts } from '../../ai-agent/ad-context';
import { productsInChat } from '../../ai-agent/chat-memory';
import { evalProducts } from './eval-catalog';
import { runFixtureTool } from './fixture-tools';

// The shown products read from the eval catalog, as the agent reads them from the shop.
export function evalProductsInChat(names: readonly string[] | undefined) {
  const products = (names ?? []).flatMap((name) => {
    const found = evalProducts.find((product) => product.name === name);
    return found
      ? [runFixtureTool('get_product', JSON.stringify({ productId: found.productId }))]
      : [];
  });
  return products.length ? productsInChat(products) : undefined;
}

// The ad's products read from the eval catalog, as the agent reads them from the shop.
export function evalAdProducts(names: readonly string[] | undefined) {
  if (!names) return undefined;
  const found = names.flatMap((name) => evalProducts.filter((product) => product.name === name));
  const block = adProducts(
    found.map(({ productId }) => runFixtureTool('get_product', JSON.stringify({ productId }))),
  );
  return { block, productIds: found.map(({ productId }) => productId) };
}
