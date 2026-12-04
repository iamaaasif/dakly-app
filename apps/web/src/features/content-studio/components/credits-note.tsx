import Link from 'next/link';

import { buttonVariants } from '@dakly/ui/button';

import { useContentCredits } from '../api/get-credits';
import { creditsLeftLabel } from './credits-left-label';
import { formatLongDate } from '@/lib/format-date';
import { useSessionContext } from '@/lib/session-context';

export function CreditsNote({ creditLimit }: { creditLimit: boolean }) {
  const credits = useContentCredits().data;
  const store = useSessionContext().data?.currentStore;
  const canTopUp = store?.canViewBilling && store.canTransferOwnership;
  return (
    <div className="space-y-2 text-center text-sm text-text-muted">
      <p>Uses 3 AI credits{credits && ` · ${creditsLeftLabel(credits.remaining)}`}</p>
      {creditLimit && (
        <div className="space-y-2">
          {credits && <p>Credits reset on {formatLongDate(credits.resetsAt)}.</p>}
          {canTopUp ? (
            <Link
              href="/billing#add-ai-credits"
              className={buttonVariants({ variant: 'secondary' })}
            >
              Add AI credits
            </Link>
          ) : (
            <p>Ask the store owner to add AI credits.</p>
          )}
        </div>
      )}
    </div>
  );
}
