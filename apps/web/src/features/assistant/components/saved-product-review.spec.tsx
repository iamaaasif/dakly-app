// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { AssistantProductReview } from '@dakly/contracts/assistant';

import { SavedProductReview } from './saved-product-review';
import { sessionContextKey } from '@/lib/session-context';

const price = {
  productId: '019c01ea-cf15-7d31-a7f5-d73d66007a01',
  name: 'Jamdani',
  version: 4,
  price: { before: 120000, after: 110000 },
};
const stock = {
  productId: '019c01ea-cf15-7d31-a7f5-d73d66007a02',
  name: 'Panjabi',
  version: 7,
  stock: { variantId: '019c01ea-cf15-7d31-a7f5-d73d66007a03', before: 12, reserved: 0, after: 0 },
};

function show(products: AssistantProductReview, { stale = false, allowed = true } = {}) {
  const writes: { path: string; body: unknown }[] = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    writes.push({ path, body: JSON.parse(String(init?.body)) });
    return stale
      ? Response.json(
          { error: { code: 'PRODUCT_CHANGED', message: 'Product changed' } },
          { status: 409 },
        )
      : Response.json(
          { id: 'edit', changedProducts: 2, changedValues: 2, createdAt: '', undoUntil: '' },
          { headers: { 'x-session-context': 'verified' } },
        );
  });
  const client = new QueryClient();
  client.setQueryData(sessionContextKey, {
    contextTag: 'verified',
    currentStore: { storeId: 'shop-a', canEditProducts: allowed },
  });
  render(
    <QueryClientProvider client={client}>
      <SavedProductReview products={products} />
    </QueryClientProvider>,
  );
  return writes;
}

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('saved product review', () => {
  it('posts the exact reviewed snapshots when staff choose a stock reason and apply', async () => {
    const writes = show([price, stock]);
    await userEvent.click(screen.getByRole('button', { name: 'View proposed changes' }));
    const apply = screen.getByRole<HTMLButtonElement>('button', { name: 'Apply' });
    expect(apply.disabled).toBe(true);
    expect(writes).toEqual([]);
    await userEvent.selectOptions(screen.getByLabelText('Reason for the stock change'), 'Recount');
    await userEvent.click(apply);
    expect(await screen.findByRole('status')).toHaveProperty(
      'textContent',
      'Product changes applied.',
    );
    expect(writes).toEqual([
      {
        path: '/api/products/bulk-edits',
        body: {
          stockReason: 'Recount',
          rows: [
            { productId: price.productId, expectedVersion: 4, pricePoisha: 110000 },
            {
              productId: stock.productId,
              expectedVersion: 7,
              stock: 0,
              expectedStock: { variantId: stock.stock.variantId, onHand: 12, reserved: 0 },
            },
          ],
        },
      },
    ]);
  });

  it('keeps a stale proposal from being applied again', async () => {
    const writes = show([price], { stale: true });
    await userEvent.click(screen.getByRole('button', { name: 'View proposed changes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'A product changed since this proposal. Ask Dakly for a new proposal.',
    );
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Apply' }).disabled).toBe(true);
    expect(writes).toHaveLength(1);
  });

  it('does not offer the review after Products edit access is lost', () => {
    const writes = show([price], { allowed: false });
    expect(screen.queryByRole('button', { name: 'View proposed changes' })).toBeNull();
    expect(writes).toEqual([]);
  });
});
