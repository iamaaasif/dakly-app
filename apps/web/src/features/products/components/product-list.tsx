import { Pencil, Plus, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { memo, useDeferredValue, useSyncExternalStore, type MouseEvent } from 'react';

import type { ProductListItem, ProductResponse, ProductReadiness } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { cn } from '@dakly/ui/cn';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@dakly/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import type { ProductColumn } from '../product-columns';
import { readinessLabels } from '../product-labels';
import { ProductActions } from './product-actions';
import {
  ProductIdentity,
  ProductPrice,
  ProductStock,
  ProductVisibility,
} from './product-list-cells';

export type ProductSelection = {
  selectedIds: ReadonlySet<string>;
  onToggle: (product: ProductResponse) => void;
  onTogglePage: (products: ProductResponse[], selected: boolean) => void;
  onProductChanged: (productId: string, saved: ProductResponse | null) => void;
};
type ProductListProps = {
  products: ProductListItem[];
  columns: ProductColumn[];
  readiness?: ProductReadiness;
  onReadiness: (readiness: ProductReadiness | undefined) => void;
  onAdjust?: (variantId: string) => void;
  selection?: ProductSelection;
};
// A row gets plain values and stable handlers, so ticking one box redraws one row.
type RowProps = {
  product: ProductListItem;
  columns: ProductColumn[];
  onAdjust?: (variantId: string) => void;
  selectable: boolean;
  selected: boolean;
  onToggle?: ProductSelection['onToggle'];
  onProductChanged?: ProductSelection['onProductChanged'];
};

const readinessFilters: ProductReadiness[] = [
  'running_low',
  'out_of_stock',
  'needs_price',
  'needs_photo',
  'hidden',
];

const desktopQuery = '(min-width: 48rem)';

function subscribeToLayout(onChange: () => void) {
  if (!window.matchMedia) return () => undefined;
  const media = window.matchMedia(desktopQuery);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

// Only the layout on screen is drawn. Both are drawn until the browser is known, so the first
// paint matches the server.
function useProductLayout() {
  return useSyncExternalStore(
    subscribeToLayout,
    () => {
      if (!window.matchMedia) return 'both';
      return window.matchMedia(desktopQuery).matches ? 'table' : 'cards';
    },
    () => 'both',
  );
}

// Rows below the first screen draw in a second, interruptible pass, so a tap on a filter or page
// answers at once.
const firstScreenProducts = 8;

export function ProductList(props: ProductListProps) {
  const { columns, onAdjust, selection } = props;
  const products = useDeferredValue(props.products, props.products.slice(0, firstScreenProducts));
  const layout = useProductLayout();
  const rowProps = (product: ProductListItem): RowProps => ({
    product,
    columns,
    onAdjust,
    selectable: Boolean(selection),
    selected: selection?.selectedIds.has(product.id) ?? false,
    onToggle: selection?.onToggle,
    onProductChanged: selection?.onProductChanged,
  });
  return (
    <>
      {layout === 'cards' ? null : (
        <div className="hidden md:block">
          <Table bare aria-label="Products">
            <ProductTableHead {...props} />
            <TableBody>
              {products.map((product) => (
                <ProductRow key={product.id} {...rowProps(product)} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {layout === 'table' ? null : (
        <ul aria-label="Products" className="divide-y divide-border md:hidden">
          {products.map((product) => (
            <ProductCard key={product.id} {...rowProps(product)} />
          ))}
        </ul>
      )}
    </>
  );
}

function ProductTableHead({
  products,
  columns,
  readiness,
  onReadiness,
  onAdjust,
  selection,
}: ProductListProps) {
  const allSelected = products.every((product) => selection?.selectedIds.has(product.id));
  return (
    <TableHeader>
      <TableRow>
        {selection ? (
          <TableHead className="w-12 pl-4">
            <Checkbox
              aria-label="Select all products on this page"
              checked={allSelected}
              onCheckedChange={(checked) => selection.onTogglePage(products, checked === true)}
            />
          </TableHead>
        ) : null}
        <TableHead>Product</TableHead>
        {columns.includes('price') ? <TableHead>Price</TableHead> : null}
        {columns.includes('stock') ? <TableHead>Stock</TableHead> : null}
        {columns.includes('status') ? (
          <TableHead>
            <ReadinessFilter readiness={readiness} onReadiness={onReadiness} />
          </TableHead>
        ) : null}
        {onAdjust ? (
          <TableHead className="pr-4 text-right whitespace-nowrap">Actions</TableHead>
        ) : null}
      </TableRow>
    </TableHeader>
  );
}

// The readiness chips moved here from the page: the column the person already reads as "state".
function ReadinessFilter({
  readiness,
  onReadiness,
}: Pick<ProductListProps, 'readiness' | 'onReadiness'>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label="Filter products by status"
        className={cn(
          'inline-flex items-center gap-1.5 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
          readiness && 'text-action',
        )}
      >
        Status
        <SlidersHorizontal aria-hidden="true" size={12} strokeWidth={2} />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuCheckboxItem
          checked={!readiness}
          onCheckedChange={() => onReadiness(undefined)}
        >
          All products
        </DropdownMenuCheckboxItem>
        {readinessFilters.map((each) => (
          <DropdownMenuCheckboxItem
            key={each}
            checked={readiness === each}
            onCheckedChange={() => onReadiness(each)}
          >
            {readinessLabels[each]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SelectProduct({
  product,
  selectable,
  selected,
  onToggle,
}: Pick<RowProps, 'product' | 'selectable' | 'selected' | 'onToggle'>) {
  if (!selectable) return null;
  return (
    <Checkbox
      aria-label={`Select ${product.name}`}
      checked={selected}
      onCheckedChange={() => onToggle?.(product)}
    />
  );
}

// The whole row opens the product; controls inside it keep their own click.
function useOpenProduct(productId: string) {
  const router = useRouter();
  return (event: MouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest('a, button, input, label, [role="checkbox"], [role="menuitem"]')) return;
    router.push(`/products/${productId}`);
  };
}

const ProductRow = memo(function ProductRow({
  product,
  columns,
  onAdjust,
  selectable,
  selected,
  onToggle,
  onProductChanged,
}: RowProps) {
  const open = useOpenProduct(product.id);
  return (
    <TableRow className="h-[72px] cursor-pointer" onClick={open}>
      {selectable ? (
        <TableCell className="w-12 pl-4">
          <SelectProduct
            product={product}
            selectable={selectable}
            selected={selected}
            onToggle={onToggle}
          />
        </TableCell>
      ) : null}
      <TableCell>
        <ProductIdentity product={product} />
      </TableCell>
      {columns.includes('price') ? (
        <TableCell>
          <ProductPrice product={product} />
        </TableCell>
      ) : null}
      {columns.includes('stock') ? (
        <TableCell>
          <ProductStock product={product} onAdjust={onAdjust} />
        </TableCell>
      ) : null}
      {columns.includes('status') ? (
        <TableCell>
          <ProductVisibility product={product} />
        </TableCell>
      ) : null}
      {onAdjust ? (
        <TableCell className="pr-4">
          <ProductRowActions
            product={product}
            onAdjust={onAdjust}
            onProductChanged={onProductChanged}
          />
        </TableCell>
      ) : null}
    </TableRow>
  );
});

const ProductCard = memo(function ProductCard({
  product,
  onAdjust,
  selectable,
  selected,
  onToggle,
  onProductChanged,
}: RowProps) {
  const open = useOpenProduct(product.id);
  return (
    <li
      className="cursor-pointer space-y-3 p-4 [contain-intrinsic-size:auto_160px] [content-visibility:auto]"
      onClick={open}
    >
      <div className="flex items-start gap-3">
        <SelectProduct
          product={product}
          selectable={selectable}
          selected={selected}
          onToggle={onToggle}
        />
        <ProductIdentity product={product} />
        <div className="ml-auto shrink-0 text-right">
          <ProductPrice product={product} />
        </div>
      </div>
      <ProductStock product={product} onAdjust={onAdjust} />
      <div className="flex items-center justify-between gap-2">
        <ProductVisibility product={product} />
        {onAdjust ? (
          <ProductRowActions
            product={product}
            onAdjust={onAdjust}
            onProductChanged={onProductChanged}
          />
        ) : null}
      </div>
    </li>
  );
});

function lowestStockVariant(variants: ProductResponse['variants']) {
  const first = variants[0];
  if (!first) return undefined;
  return variants.reduce((lowest, v) => (v.available < lowest.available ? v : lowest), first);
}

function ProductRowActions({
  product,
  onAdjust,
  onProductChanged,
}: Pick<RowProps, 'product' | 'onAdjust' | 'onProductChanged'>) {
  const variant = product.isStockTracked ? lowestStockVariant(product.variants) : undefined;
  return (
    <div className="flex items-center justify-end gap-3">
      {variant && onAdjust ? (
        <Button
          variant="secondary"
          size="sm"
          className="gap-1 px-3 font-semibold whitespace-nowrap"
          aria-label={`Restock ${product.name}`}
          onClick={() => onAdjust(variant.id)}
        >
          <Plus aria-hidden="true" size={12} strokeWidth={2.5} />
          Restock
        </Button>
      ) : null}
      <Link
        href={`/products/${product.id}`}
        aria-label={`Edit ${product.name}`}
        className="inline-grid size-8 place-items-center rounded-md text-text-secondary hover:bg-neutral-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Pencil aria-hidden="true" size={15} strokeWidth={1.75} />
      </Link>
      <ProductActions
        product={product}
        presentation="menu"
        onArchived={() => onProductChanged?.(product.id, null)}
        onHidden={(saved) => onProductChanged?.(saved.id, saved)}
      />
    </div>
  );
}
