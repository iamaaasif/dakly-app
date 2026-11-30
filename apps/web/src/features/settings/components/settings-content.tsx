'use client';
import { defaultProductCardButtons } from '@dakly/contracts/product-card';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useStoreSettings } from '../api/store-settings';
import { ProductCardButtonsForm } from './product-card-buttons-form';
import { StoreForm } from './store-form';
import { useSessionContext } from '@/lib/session-context';

export function SettingsContent() {
  const settings = useStoreSettings();
  const { data: session } = useSessionContext();
  const editable = Boolean(session?.currentStore?.canEditStoreSettings);
  if (settings.isPending) return <Skeleton className="h-64 w-full" />;
  return (
    <>
      {settings.error ? (
        <QueryError message={settings.error.message} onRetry={() => void settings.refetch()} />
      ) : null}
      {settings.data ? (
        <div className="space-y-6">
          <StoreForm store={settings.data} editable={editable} />
          <ProductCardButtonsForm
            settings={settings.data.productCardButtons ?? defaultProductCardButtons}
            editable={editable}
          />
        </div>
      ) : null}
    </>
  );
}
