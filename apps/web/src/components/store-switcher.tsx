import { ChevronDown } from 'lucide-react';
import { useId } from 'react';

import type { SessionContext } from '@dakly/contracts/sessions';
import { Button } from '@dakly/ui/button';

import { useStoreOptions } from './use-store-options';
import { initialsOf } from '@/lib/initials';

type StoreSwitcherProps = {
  session: SessionContext;
  onSwitch: (storeId: string) => Promise<void>;
};
export function StoreSwitcher({ session, onSwitch }: StoreSwitcherProps) {
  const { shops, options } = useStoreOptions(session);
  const selectId = useId();
  const planId = useId();
  const current = session.currentStore;
  const plan = current?.planName;
  if (!session.hasMemberships) return <p className="px-2 text-sm text-text-muted">No shop yet</p>;
  return (
    <div className="relative w-full min-w-0">
      <div className="shadow-sm relative flex min-h-10 items-center gap-2.5 rounded-lg border border-border bg-surface px-2 hover:border-border-strong has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-focus max-md:min-h-11">
        <span
          aria-hidden="true"
          className="grid size-7 shrink-0 place-items-center rounded-md bg-inverse text-xs font-semibold text-on-primary"
        >
          {current ? initialsOf(current.name) : ''}
        </span>
        <ShopChoiceLabel selectId={selectId} planId={planId} shopName={current?.name} plan={plan} />
        <ChevronDown aria-hidden="true" size={16} className="shrink-0 text-text-muted" />
        <select
          id={selectId}
          aria-describedby={plan ? planId : undefined}
          value={session.currentStore?.storeId ?? ''}
          onChange={(event) => void onSwitch(event.target.value)}
          className="absolute -inset-px size-[calc(100%+2px)] cursor-pointer opacity-0"
        >
          <option value="" disabled>
            Choose a shop
          </option>
          {options.map((store) => (
            <option key={store.storeId} value={store.storeId}>
              {store.name}
            </option>
          ))}
        </select>
      </div>
      <ShopListStatus shops={shops} />
    </div>
  );
}

function ShopChoiceLabel({
  selectId,
  planId,
  shopName,
  plan,
}: {
  selectId: string;
  planId: string;
  shopName?: string;
  plan?: string;
}) {
  return (
    <div className="min-w-0 flex-1">
      <label
        htmlFor={selectId}
        className={plan ? 'sr-only' : 'block text-xs leading-4 text-text-muted'}
      >
        Current shop
      </label>
      <p aria-hidden="true" className="truncate text-sm leading-5 font-semibold">
        {shopName ?? 'Choose a shop'}
      </p>
      {plan ? (
        <p id={planId} className="truncate text-xs leading-4 text-text-muted">
          {plan} plan
        </p>
      ) : null}
    </div>
  );
}

function ShopListStatus({ shops }: { shops: ReturnType<typeof useStoreOptions>['shops'] }) {
  // The current shop already shows, so a pending list needs no visible note on every page load.
  if (shops.isPending)
    return (
      <p role="status" className="sr-only">
        Loading shops…
      </p>
    );
  if (!shops.error && !shops.hasNextPage) return null;
  return (
    <div className="shadow-md absolute top-full left-0 z-40 mt-1 space-y-2 rounded-lg border border-border bg-surface p-2 text-sm">
      {shops.error ? (
        <p role="alert">
          Could not load shops.{' '}
          <Button variant="secondary" onClick={() => void shops.refetch()}>
            Retry shops
          </Button>
        </p>
      ) : null}
      {shops.hasNextPage ? (
        <Button
          variant="secondary"
          loading={shops.isFetchingNextPage}
          onClick={() => void shops.fetchNextPage()}
        >
          Load more shops
        </Button>
      ) : null}
    </div>
  );
}
