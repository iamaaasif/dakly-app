import Link from 'next/link';

import type { ProviderHealthRow } from '@dakly/contracts/ops-reports';
import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';

function health(row: ProviderHealthRow) {
  const attempts = row.hourAttempts || row.dayAttempts;
  const failures = row.hourAttempts ? row.hourFailures : row.dayFailures;
  const window = row.hourAttempts ? 'last hour' : 'last day';
  const rate = failures / attempts;
  if (attempts === 0) return { label: 'No traffic', variant: 'neutral', window } as const;
  if (rate >= 0.2) return { label: 'Incident', variant: 'danger', window } as const;
  if (rate >= 0.05) return { label: 'Degraded', variant: 'warning', window } as const;
  return { label: 'Healthy', variant: 'success', window } as const;
}

export function HomeProviderHealth({ providers }: { providers: ProviderHealthRow[] }) {
  return (
    <Card className="space-y-3 p-4">
      <section aria-labelledby="home-provider-health" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="home-provider-health" className="text-lg font-semibold">
            Provider health
          </h2>
          <Link href="/operations" className="text-sm text-action underline">
            Operations
          </Link>
        </div>
        {providers.length === 0 ? (
          <p className="text-sm text-text-muted">No provider traffic in the last day.</p>
        ) : (
          <ul className="divide-y divide-border">
            {providers.map((row) => {
              const status = health(row);
              const failures = row.hourAttempts ? row.hourFailures : row.dayFailures;
              const attempts = row.hourAttempts || row.dayAttempts;
              return (
                <li key={row.provider} className="flex items-start justify-between gap-3 py-2">
                  <div className="min-w-0">
                    <p className="font-medium break-words">{row.provider}</p>
                    <p className="text-sm text-text-muted">
                      {failures} of {attempts} failed in the {status.window}
                    </p>
                  </div>
                  <Badge variant={status.variant}>{status.label}</Badge>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </Card>
  );
}
