import { Skeleton } from '@dakly/ui/skeleton';

// Rows shaped like real chat rows, so the list does not jump when the data arrives.
export function ChatRowsLoading() {
  return (
    <div role="status" className="divide-y divide-border">
      <p className="sr-only">Loading chats…</p>
      {Array.from({ length: 8 }, (_, index) => (
        <div key={index} className="flex gap-3 px-3.5 py-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-32 max-w-full" />
              <Skeleton className="h-3 w-10" />
            </div>
            <Skeleton className="h-3.5 w-48 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
