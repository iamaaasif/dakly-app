'use client';
import { Info, Store } from 'lucide-react';
import { useContext } from 'react';

import type { SessionContext, UserStore } from '@dakly/contracts/sessions';
import { Badge } from '@dakly/ui/badge';
import { Button, buttonVariants } from '@dakly/ui/button';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';
import {
  Table,
  TableBody,
  TableCard,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@dakly/ui/table';

import { SessionActions } from '@/components/session-actions';
import { UrlLink } from '@/components/url-link';
import { useStoreOptions } from '@/components/use-store-options';
import { initialsOf } from '@/lib/initials';
import { useSessionContext } from '@/lib/session-context';

export function AccountStores() {
  const { data } = useSessionContext();
  return data ? <StoreList session={data} /> : <Skeleton className="h-44 w-full" />;
}

function StoreList({ session }: { session: SessionContext }) {
  const { shops, options } = useStoreOptions(session);
  const actions = useContext(SessionActions);
  const empty = !shops.isPending && !shops.error && !options.length;
  return (
    <>
      <TableCard>
        <header className="space-y-0.5 px-4 py-4">
          <h2 className="text-md font-semibold text-text">Stores</h2>
          <p className="text-sm text-text-muted">
            Each store has its own customers, campaigns and plan.
          </p>
        </header>
        {shops.isPending && session.hasMemberships ? <Skeleton className="m-4 h-12" /> : null}
        {shops.error ? (
          <div className="p-4">
            <QueryError
              message="Could not load stores."
              onRetry={() => void shops.refetch()}
              retryLabel="Retry stores"
            />
          </div>
        ) : null}
        {options.length ? (
          <StoresTable
            options={options}
            current={session.currentStore}
            onSwitch={actions?.onSwitch}
          />
        ) : null}
        {empty ? (
          <EmptyState
            icon={Store}
            title="No stores"
            description="Stores appear here when you join a team."
          />
        ) : null}
        {shops.hasNextPage ? (
          <div className="border-t border-border p-4">
            <Button
              variant="secondary"
              loading={shops.isFetchingNextPage}
              onClick={() => void shops.fetchNextPage()}
            >
              Load more stores
            </Button>
          </div>
        ) : null}
      </TableCard>
      <p className="flex items-start gap-2 px-1 text-sm text-text-muted">
        <Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        Your profile and security settings apply to every store.
      </p>
    </>
  );
}

type StoreTableProps = {
  current: SessionContext['currentStore'];
  onSwitch?: (storeId: string) => Promise<void>;
};

function StoresTable({ options, current, onSwitch }: StoreTableProps & { options: UserStore[] }) {
  // TODO(backend): The account store list exposes only names and IDs.
  return (
    <Table bare>
      <TableHeader>
        <TableRow>
          <TableHead scope="col" className="pl-4">
            Store
          </TableHead>
          <TableHead scope="col" className="text-right">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {options.map((option) => (
          <StoreRow key={option.storeId} {...{ current, onSwitch, option }} />
        ))}
      </TableBody>
    </Table>
  );
}

function StoreRow({ current, option, onSwitch }: StoreTableProps & { option: UserStore }) {
  const { storeId, name } = option;
  const active = current?.storeId === storeId;
  return (
    <TableRow>
      <TableCell className="pl-4">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="grid size-9 shrink-0 place-items-center rounded-md bg-primary-soft text-xs font-semibold text-action-hover"
          >
            {initialsOf(name)}
          </span>
          <div className="min-w-0 space-y-1">
            <p className="font-semibold break-words">{name}</p>
            {active ? <Badge variant="success">Current store</Badge> : null}
          </div>
        </div>
      </TableCell>
      <TableCell className="pr-4 text-right">
        <StoreAction
          {...{ active, option, onSwitch }}
          canViewSettings={Boolean(current?.canViewStoreSettings)}
        />
      </TableCell>
    </TableRow>
  );
}

function StoreAction({
  option,
  active,
  canViewSettings,
  onSwitch,
}: {
  option: UserStore;
  active: boolean;
  canViewSettings: boolean;
  onSwitch?: StoreTableProps['onSwitch'];
}) {
  if (!active)
    return onSwitch ? (
      <Button
        variant="secondary"
        onClick={() => void onSwitch(option.storeId)}
        aria-label={`Access ${option.name}`}
      >
        Access
      </Button>
    ) : null;
  if (!canViewSettings) return null;
  return (
    <UrlLink
      href="/settings?tab=store"
      className={buttonVariants({
        variant: 'secondary',
        size: 'sm',
        className: 'min-h-10 text-center',
      })}
    >
      Store settings
    </UrlLink>
  );
}
