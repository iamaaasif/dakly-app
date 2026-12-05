import { Skeleton } from '@dakly/ui/skeleton';

export function IntegrationsLoading() {
  return (
    <main
      className="mx-auto w-full max-w-7xl space-y-4 px-4 py-6 md:px-8 lg:px-12"
      role="status"
      aria-label="Loading integrations"
    >
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
    </main>
  );
}
