'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type { AssistantProductDraft } from '@dakly/contracts/assistant';
import type { ProductResponse } from '@dakly/contracts/products';
import { ApiError } from '@dakly/ui/api-client';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';

import { useChangeProduct } from '../api/change-product';
import { useGetProduct } from '../api/get-product';
import { assistantFilledFields } from '../product-assistant-draft';
import type { QuickAddHandoff } from '../quick-add-handoff';
import { clearProductDraft } from '../use-product-draft';
import { useStagedPhotos } from '../use-staged-photos';
import { ProductActions } from './product-actions';
import { ProductChatPreview } from './product-chat-preview';
import { ProductForm } from './product-form';
import { ProductSaveError } from './product-form-layout';
import { ProductLivePreview } from './product-live-preview';
import { ProductPhotos } from './product-photos';
import { ProductStagedPhotos } from './product-staged-photos';
import { ProductStatusField } from './product-status-field';
import { ProductsLoading } from './products-loading';
import { useProductCardButtons } from '@/lib/product-card-buttons';
import { useSessionContext } from '@/lib/session-context';

type NewProductPageProps = {
  initial?: QuickAddHandoff;
  assistantDraft?: AssistantProductDraft;
  duplicateId?: string;
};

export function NewProductPage({ duplicateId, ...draft }: NewProductPageProps) {
  if (duplicateId) return <DuplicateProduct key={duplicateId} productId={duplicateId} />;
  return <NewProductForm {...draft} />;
}

function DuplicateProduct({ productId }: { productId: string }) {
  const { data, error, refetch } = useGetProduct(productId);
  if (!data && error)
    return (
      <div className="p-6">
        <QueryError message={error.message} onRetry={() => refetch()} retryLabel="Retry product" />
      </div>
    );
  if (!data) return <ProductsLoading />;
  return <NewProductForm duplicateSource={data} />;
}

type NewProductFormProps = Omit<NewProductPageProps, 'duplicateId'> & {
  duplicateSource?: ProductResponse;
};

function NewProductForm({ initial, assistantDraft, duplicateSource }: NewProductFormProps) {
  const router = useRouter();
  const staged = useStagedPhotos();
  const { data: buttonSettings } = useProductCardButtons();
  const storeId = useSessionContext().data?.currentStore?.storeId;
  return (
    <ProductForm
      initial={initial}
      photos={staged}
      assistantDraft={assistantDraft}
      duplicateSource={duplicateSource}
      onSaved={(product) => {
        if (storeId) clearProductDraft(storeId);
        router.replace(`/products/${product.id}`);
      }}
      page={{
        title: 'New product',
        backHref: '/products',
        notice: assistantDraft ? <AssistantNotice draft={assistantDraft} /> : undefined,
        photos: <ProductStagedPhotos staged={staged} />,
        stagedPhotos: staged.photos.flatMap(({ fileId, previewUrl }) =>
          fileId ? [{ id: fileId, url: previewUrl }] : [],
        ),
        status: <StatusCard />,
        preview: (
          <ProductLivePreview
            photoUrl={staged.photos[0]?.previewUrl}
            buttonSettings={buttonSettings}
          />
        ),
      }}
    />
  );
}

export function EditProductPage({ productId }: { productId: string }) {
  const { data, error, refetch } = useGetProduct(productId);
  const [saves, setSaves] = useState(0);
  const [reloadError, setReloadError] = useState<Error | null>(null);
  const { data: session } = useSessionContext();
  if (!data && error)
    return (
      <div className="p-6">
        <QueryError message={error.message} onRetry={() => refetch()} retryLabel="Retry product" />
      </div>
    );
  if (!data) return <ProductsLoading />;
  // After a save the form starts again from what the server holds, so new rows have their ids.
  return (
    <LoadedProductPage
      key={`${data.id}:${saves}`}
      product={data}
      reloadError={reloadError}
      readOnly={!session?.currentStore?.canEditProducts}
      onReload={async () => {
        const next = await refetch();
        setReloadError(next.error);
        if (next.isSuccess) setSaves((count) => count + 1);
      }}
    />
  );
}

type LoadedProductPageProps = {
  product: ProductResponse;
  readOnly: boolean;
  onReload: () => Promise<void>;
  reloadError: Error | null;
};

function LoadedProductPage({ product, readOnly, onReload, reloadError }: LoadedProductPageProps) {
  const router = useRouter();
  const { data: buttonSettings } = useProductCardButtons();
  const stock = stockKey(product);
  const [loaded, setLoaded] = useState({ version: product.version, stock });
  const changeStatus = useChangeProduct(product.id, (saved) =>
    setLoaded((previous) => ({ ...previous, version: saved.version })),
  );
  const statusError = changeStatus.error;
  const statusConflict = statusError instanceof ApiError && statusError.code === 'PRODUCT_CHANGED';
  // Stock updates can refresh the form while this is still the version it loaded.
  if (product.version === loaded.version && stock !== loaded.stock) setLoaded({ ...loaded, stock });
  return (
    <ProductForm
      key={loaded.stock}
      product={product}
      expectedVersion={loaded.version}
      statusConflict={statusConflict ? statusError : undefined}
      onReload={reloadError ? undefined : onReload}
      onSaved={(_saved, failedStock) => {
        // A fresh read replaces both the version and the stock baseline for the next save.
        if (!failedStock.length) void onReload();
      }}
      page={{
        title: product.name,
        backHref: '/products',
        photos: <ProductPhotos product={product} />,
        readOnly,
        notice: (
          <ProductPageNotice readOnly={readOnly} reloadError={reloadError} onReload={onReload} />
        ),
        productActions: (
          <ProductActions
            product={product}
            presentation="buttons"
            onArchived={() => router.replace('/products')}
          />
        ),
        status: (
          <StatusCard
            product={product}
            disabled={changeStatus.isPending}
            error={statusConflict ? null : statusError}
            onChangeStatus={(status) =>
              changeStatus.mutate({ status, expectedVersion: loaded.version })
            }
          />
        ),
        preview: <ProductChatPreview product={product} buttonSettings={buttonSettings} />,
      }}
    />
  );
}

function ProductPageNotice({
  readOnly,
  reloadError,
  onReload,
}: Pick<LoadedProductPageProps, 'readOnly' | 'reloadError' | 'onReload'>) {
  if (reloadError instanceof ApiError && reloadError.code === 'PRODUCT_NOT_FOUND')
    return (
      <p role="alert" className="text-danger">
        {reloadError.message}
      </p>
    );
  if (reloadError)
    return <QueryError message={reloadError.message} onRetry={onReload} retryLabel="Reload" />;
  return readOnly ? (
    <p role="status" className="text-sm text-text-muted">
      You can view products but not edit them.
    </p>
  ) : null;
}

function stockKey(product: ProductResponse) {
  return product.variants
    .map(({ id, onHand }) => `${id}:${onHand}`)
    .sort()
    .join(',');
}

function AssistantNotice({ draft }: { draft: AssistantProductDraft }) {
  return (
    <p role="status" className="rounded-lg border border-ai-soft bg-ai-soft p-3 text-sm text-text">
      <span className="font-semibold">Filled in by Dakly AI:</span>{' '}
      {assistantFilledFields(draft).join(', ')}. Check each one. Nothing is saved until you press
      Create.
    </p>
  );
}

type StatusCardProps = {
  product?: ProductResponse;
  disabled?: boolean;
  error?: Error | null;
  onChangeStatus?: (status: 'active' | 'hidden') => void;
};

function StatusCard({ product, disabled, error, onChangeStatus }: StatusCardProps) {
  return (
    <Card
      role="group"
      aria-label="Product status"
      className="space-y-3 rounded-lg p-5 shadow-none [&_label]:text-base [&_label]:font-normal"
    >
      <ProductStatusField
        savedStatus={product?.status}
        onChangeStatus={onChangeStatus}
        disabled={disabled}
      />
      <ProductSaveError error={error} />
    </Card>
  );
}
