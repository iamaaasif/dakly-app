import { Skeleton } from '@dakly/ui/skeleton';

// Shapes follow the real pages (header, toolbar, table or cards) so nothing jumps when data arrives.
function Frame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <main role="status" aria-busy="true" className="space-y-4 p-4 md:p-8">
      <p className="sr-only">{label}</p>
      <header className="space-y-1.5">
        <Skeleton className="h-7 w-48 max-w-full bg-border" />
        <Skeleton className="h-4 w-72 max-w-full bg-border" />
      </header>
      {children}
    </main>
  );
}

export function ListPageSkeleton({ label = 'Loading…' }: { label?: string }) {
  return (
    <Frame label={label}>
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-10 w-full bg-border sm:w-72" />
        <Skeleton className="h-10 w-24 bg-border" />
        <Skeleton className="h-10 w-24 bg-border" />
      </div>
      <div className="divide-y divide-border rounded-lg border border-border bg-surface">
        {Array.from({ length: 7 }, (_, row) => (
          <div key={row} className="flex items-center gap-3 p-4">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-1/2 max-w-xs" />
              <Skeleton className="h-3 w-1/3 max-w-[12rem]" />
            </div>
            <Skeleton className="hidden h-6 w-20 sm:block" />
          </div>
        ))}
      </div>
    </Frame>
  );
}

export function CardsPageSkeleton({ label = 'Loading…' }: { label?: string }) {
  return (
    <Frame label={label}>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, card) => (
          <Skeleton key={card} className="h-24 rounded-lg bg-border" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-72 rounded-lg bg-border" />
        <Skeleton className="h-72 rounded-lg bg-border" />
      </div>
    </Frame>
  );
}

export function DetailPageSkeleton({ label = 'Loading…' }: { label?: string }) {
  return (
    <Frame label={label}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4 rounded-lg border border-border bg-surface p-4 md:p-6">
          {Array.from({ length: 5 }, (_, field) => (
            <div key={field} className="space-y-2">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-10 w-full" />
            </div>
          ))}
        </div>
        <Skeleton className="h-64 rounded-lg bg-border" />
      </div>
    </Frame>
  );
}

// The Inbox owns the whole viewport, so its placeholder is a list pane beside a thread pane.
export function InboxSkeleton() {
  return (
    <div role="status" aria-busy="true" className="flex min-h-0 flex-1">
      <p className="sr-only">Loading your inbox…</p>
      <div className="w-full space-y-3 border-border p-3 md:w-96 md:border-r">
        <Skeleton className="h-10 w-full bg-border" />
        {Array.from({ length: 8 }, (_, row) => (
          <div key={row} className="flex items-center gap-3">
            <Skeleton className="size-10 shrink-0 rounded-full bg-border" />
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3 bg-border" />
              <Skeleton className="h-3 w-full bg-border" />
            </div>
          </div>
        ))}
      </div>
      <div className="hidden flex-1 space-y-3 p-6 md:block">
        <Skeleton className="h-6 w-48 bg-border" />
        <Skeleton className="ml-auto h-12 w-2/5 rounded-lg bg-border" />
        <Skeleton className="h-12 w-1/2 rounded-lg bg-border" />
        <Skeleton className="ml-auto h-12 w-1/3 rounded-lg bg-border" />
      </div>
    </div>
  );
}
