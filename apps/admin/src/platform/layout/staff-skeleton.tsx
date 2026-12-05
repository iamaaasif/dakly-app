import { Skeleton } from '@dakly/ui/skeleton';

// Keeps the loading text for screen readers while sighted users see the shape of the list.
export function ListSkeleton({ label, rows = 3 }: { label: string; rows?: number }) {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-20 w-full" />
      ))}
    </div>
  );
}

export function StaffPageSkeleton({ label }: { label: string }) {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-4 md:px-6 md:py-8">
      <Skeleton className="h-9 w-28" />
      <Skeleton className="h-7 w-56" />
      <ListSkeleton label={label} />
    </main>
  );
}
