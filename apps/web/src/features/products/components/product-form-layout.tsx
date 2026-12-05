import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, type ReactNode } from 'react';
import { useWatch } from 'react-hook-form';

import type {
  ProductFormValues,
  ProductPhotoResponse,
  ProductResponse,
} from '@dakly/contracts/products';
import { ApiError } from '@dakly/ui/api-client';
import { Card } from '@dakly/ui/card';
import { cn } from '@dakly/ui/cn';
import { QueryError } from '@dakly/ui/query-error';

import { ProductDescriptionField } from './product-description-field';
import { ProductDeliveryFields, ProductNameFields, ProductPriceFields } from './product-fields';
import { ProductBrandField, ProductCategoryField } from './product-list-fields';
import { ProductNegotiationFields } from './product-negotiation-fields';
import { ProductCollectionsField, ProductTagsField } from './product-tags-field';
import { ProductInventory, ProductVariantsCard } from './product-variants-card';

const editorWidth = 'mx-auto w-full max-w-5xl px-4 md:px-8';
const editorCard = 'p-4 shadow-none sm:p-5';

export type ProductFormPage = {
  title: string;
  backHref: string;
  photos: ReactNode;
  stagedPhotos?: ProductPhotoResponse[];
  status: ReactNode;
  preview?: ReactNode;
  notice?: ReactNode;
  productActions?: ReactNode;
  readOnly?: boolean;
};

type ProductSaveErrorProps = {
  error?: { type?: string | number; message?: string } | Error | null;
  onReload?: () => void;
};

export function ProductSaveError({ error, onReload }: ProductSaveErrorProps) {
  if (!error?.message) return null;
  const code = productSaveErrorCode(error);
  return code === 'PRODUCT_CHANGED' && onReload ? (
    <ProductVersionConflict message={error.message} onReload={onReload} />
  ) : (
    <p role="alert" className="text-danger">
      {error.message}
    </p>
  );
}

function ProductVersionConflict({ message, onReload }: { message: string; onReload: () => void }) {
  const notice = useRef<HTMLDivElement>(null);
  useEffect(() => notice.current?.focus(), []);
  return (
    <div ref={notice} tabIndex={-1} className="scroll-mt-24">
      <QueryError message={message} onRetry={onReload} retryLabel="Reload" />
    </div>
  );
}

function productSaveErrorCode(error: ProductSaveErrorProps['error']) {
  if (error instanceof ApiError) return error.code;
  return error && 'type' in error ? error.type : undefined;
}

function FieldCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className={cn('space-y-3.5', editorCard)}>
      <h2 className="text-base font-semibold text-text">{title}</h2>
      {children}
    </Card>
  );
}

function PageSidebar({ page }: { page: ProductFormPage }) {
  return (
    <fieldset
      disabled={page.readOnly}
      className="min-w-0 space-y-4 max-lg:order-3 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:space-y-5"
    >
      {page.status}
      <FieldCard title="Organisation">
        <ProductCategoryField onPage />
        <ProductTagsField />
        <ProductBrandField onPage />
        <ProductCollectionsField />
      </FieldCard>
      <FieldCard title="Packaging">
        <ProductDeliveryFields />
      </FieldCard>
      {page.preview}
    </fieldset>
  );
}

type ProductFormPageLayoutProps = {
  page: ProductFormPage;
  product?: ProductResponse;
  actions: ReactNode;
  saveError: ProductSaveErrorProps;
  onOptionDraftChange: (editing: boolean) => void;
};

export function ProductFormPageLayout(props: ProductFormPageLayoutProps) {
  const { page, product, actions, saveError, onOptionDraftChange } = props;
  const productId = product?.id;
  const conflict = productSaveErrorCode(saveError.error) === 'PRODUCT_CHANGED';
  return (
    <div className="bg-background">
      <ProductPageHeader {...page} actions={actions} />
      <div
        className={cn(
          editorWidth,
          'grid min-w-0 items-start gap-4 pt-2 pb-24 md:pb-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-5',
        )}
      >
        <fieldset disabled={page.readOnly} className="min-w-0 space-y-4">
          {page.notice}
          {conflict ? <ProductSaveError {...saveError} /> : null}
          <Card className={cn('space-y-4', editorCard)}>
            <ProductNameFields productId={productId} onPage />
            <ProductDescriptionField productId={productId} onPage />
          </Card>
        </fieldset>
        <PageSidebar page={page} />
        <div className="min-w-0 space-y-4 max-lg:order-2 lg:col-start-1 lg:row-start-2 lg:space-y-5">
          <fieldset disabled={page.readOnly} className="min-w-0 space-y-4 lg:space-y-5">
            <Card className="space-y-3.5 p-4 shadow-none">{page.photos}</Card>
            <PagePricing productId={productId} readOnly={page.readOnly} />
            <FieldCard title="Inventory management">
              <ProductInventory product={product} />
            </FieldCard>
          </fieldset>
          <Card className="p-4 shadow-none">
            <ProductVariantsCard
              product={product}
              stagedPhotos={page.stagedPhotos}
              readOnly={page.readOnly}
              onOptionDraftChange={onOptionDraftChange}
            />
          </Card>
          {conflict ? null : <ProductSaveError {...saveError} />}
        </div>
      </div>
    </div>
  );
}

function PagePricing({ productId, readOnly }: { productId?: string; readOnly?: boolean }) {
  const [options, negotiating] = useWatch<ProductFormValues, ['options', 'negotiationEnabled']>({
    name: ['options', 'negotiationEnabled'],
  });
  const hasVariants = Boolean(options?.length);
  return (
    <>
      {!hasVariants && (
        <FieldCard title="Price">
          <ProductPriceFields productId={productId} onPage />
        </FieldCard>
      )}
      {!readOnly && (!hasVariants || negotiating) && (
        <Card role="group" aria-label="Price negotiation" className={editorCard}>
          <ProductNegotiationFields />
        </Card>
      )}
    </>
  );
}

type ProductPageHeaderProps = Pick<ProductFormPage, 'title' | 'backHref' | 'readOnly'> &
  Pick<ProductFormPageLayoutProps, 'actions'>;

function ProductPageHeader({ title, backHref, actions, readOnly }: ProductPageHeaderProps) {
  return (
    <div
      className={cn(
        editorWidth,
        'sticky top-0 z-10 flex items-center gap-3 bg-background py-4 md:top-[3.5625rem]',
      )}
    >
      <Link
        href={backHref}
        aria-label="Back to products"
        className="inline-flex size-10 shrink-0 items-center justify-center rounded-md bg-neutral-soft text-text-secondary hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:size-11"
      >
        <ArrowLeft aria-hidden="true" size={20} />
      </Link>
      <h1 className="min-w-0 flex-1 truncate text-lg font-semibold text-text">{title}</h1>
      {/* On a phone the save buttons sit in a bar at the bottom so the title keeps its room. */}
      {readOnly ? null : (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:static md:z-auto md:border-0 md:bg-transparent md:p-0">
          {actions}
        </div>
      )}
    </div>
  );
}
