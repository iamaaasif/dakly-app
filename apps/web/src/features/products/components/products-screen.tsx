'use client';
import dynamic from 'next/dynamic';
import { useCallback, useState } from 'react';

import type { ProductListQuery, ProductListResponse } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { PageHeader } from '@dakly/ui/page-header';

import { productsSearch, useProducts } from '../api/products';
import { useBulkSelection } from '../use-bulk-selection';
import { ProductBulkSection } from './product-bulk-section';
import { ProductResults } from './product-results';
import { RestockDialog } from './restock-dialog';
import { StorePage } from '@/components/store-page';
import { handOffProductChange, useHandedOffProductChange } from '@/lib/assistant-product-handoff';
import { useSessionContext } from '@/lib/session-context';
import { useLazyUrlQuery, useUrlRouter } from '@/lib/use-url-query';

// Dialogs open on a tap, so each loads when first needed. The restock dialog stays in the
// page because it reads the focused opener when it mounts, and a late mount loses it.
const ImportProductsDialog = dynamic(() =>
  import('./import-products-dialog').then((m) => m.ImportProductsDialog),
);
const ProductBulkPanel = dynamic(() =>
  import('./product-bulk-panel').then((m) => m.ProductBulkPanel),
);
const QuickAddModal = dynamic(() => import('./quick-add-modal').then((m) => m.QuickAddModal));

const loadProductsScreenParser = () =>
  import('../products-screen-query').then((m) => m.parseProductsScreen);

type ProductsScreenProps = {
  query: ProductListQuery;
  adjust?: string;
  importing?: '1';
};
export function ProductsScreen(initial: ProductsScreenProps) {
  const { query, adjust, importing } = useLazyUrlQuery(initial, loadProductsScreenParser);
  const { data: session } = useSessionContext();
  const products = useProducts(query);
  const router = useUrlRouter();
  const [quickAdding, setQuickAdding] = useState(false);
  const listHref = `/products?${productsSearch(query)}`;
  const onAdjust = useCallback(
    (id: string) => router.push(`${listHref}&adjust=${encodeURIComponent(id)}`),
    [router, listHref],
  );
  const canEdit = Boolean(session?.currentStore?.canEditProducts);
  const bulk = useBulkSelection(canEdit);
  const editActions = canEdit
    ? {
        onAddProduct: () => setQuickAdding(true),
        onImport: () => router.push(`${listHref}&import=1`),
        onAdjust,
      }
    : {};
  return (
    <StorePage permission="canViewProducts">
      <main className="space-y-5 p-4 md:p-8">
        <ProductsHeader onAddProduct={editActions.onAddProduct} />
        <section aria-label="Product catalogue">
          <ProductResults
            query={query}
            products={products}
            {...editActions}
            selection={bulk.selection}
          >
            <AssistantChange canEdit={canEdit} />
            <ProductBulkSection bulk={bulk} />
          </ProductResults>
        </section>
        <ImportDialog
          open={Boolean(importing && canEdit)}
          onClose={() => router.replace(listHref)}
        />
        {quickAdding && canEdit ? <QuickAddModal onClose={() => setQuickAdding(false)} /> : null}
        <SelectedRestock
          products={products.data}
          variantId={canEdit ? adjust : undefined}
          onClose={() => {
            router.replace(listHref);
            if (adjust) returnFocusToStockChip(adjust);
          }}
        />
      </main>
    </StorePage>
  );
}

function ProductsHeader({ onAddProduct }: { onAddProduct?: () => void }) {
  return (
    <PageHeader
      title="Products"
      description="What you sell, with prices, sizes and stock. Dakly uses it to answer chats, take orders and sell in the shop."
      actions={
        onAddProduct ? (
          <Button onClick={onAddProduct} className="gap-1.5" data-shortcut="new">
            <span aria-hidden="true">+</span> Add product
          </Button>
        ) : null
      }
    />
  );
}

function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <ImportProductsDialog onClose={onClose} /> : null;
}

// A change Ask Dakly AI prepared opens here as the bulk edit review, over the list.
function AssistantChange({ canEdit }: { canEdit: boolean }) {
  const change = useHandedOffProductChange();
  if (!change || !canEdit) return null;
  return (
    <ProductBulkPanel
      key={change.rows.map((row) => row.productId).join()}
      products={change.products}
      preset={undefined}
      proposed={change.rows}
      onClose={() => handOffProductChange(undefined)}
    />
  );
}

// The list shows the table or the cards for the screen size, so after a resize the button that
// opened the dialog may be gone. Focus goes to the one on screen.
function returnFocusToStockChip(variantId: string) {
  window.setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const chips = document.querySelectorAll<HTMLElement>(`[data-adjust-variant="${variantId}"]`);
    [...chips].find((chip) => chip.offsetParent !== null)?.focus();
  }, 0);
}

type SelectedRestockProps = {
  products?: ProductListResponse;
  variantId?: string;
  onClose: () => void;
};
function SelectedRestock({ products, variantId, onClose }: SelectedRestockProps) {
  if (!variantId || !products) return null;
  const product = products.items.find((item) =>
    item.variants.some((variant) => variant.id === variantId),
  );
  if (!product) return <p role="alert">That product is not on this page.</p>;
  return <RestockDialog product={product} onClose={onClose} />;
}
