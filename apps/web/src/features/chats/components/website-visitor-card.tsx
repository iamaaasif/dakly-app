import type { ContactIdentityResponse } from '@dakly/contracts/contacts';

import { formatDateTime } from '@/lib/format-date';

export function WebsiteVisitorCard({ identities }: { identities: ContactIdentityResponse[] }) {
  const visitor = identities.find(({ channel }) => channel === 'website');
  if (!visitor) return null;
  return (
    <section aria-label="Website visitor" className="space-y-1 rounded-md border border-border p-3">
      <h3 className="text-xs font-semibold text-text-muted">Website visitor</h3>
      <p className="text-xs text-text-muted">First seen {formatDateTime(visitor.firstSeenAt)}</p>
      {visitor.lastPageUrl ? (
        <p className="text-xs break-all">Last page: {visitor.lastPageUrl}</p>
      ) : null}
    </section>
  );
}
