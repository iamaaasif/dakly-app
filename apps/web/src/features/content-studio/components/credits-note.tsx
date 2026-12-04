import Link from 'next/link';

import type { ContentCredits } from '@dakly/contracts/content-writing';
import { Button, buttonVariants } from '@dakly/ui/button';

import { creditsLeftLabel } from './credits-left-label';
import { formatLongDate } from '@/lib/format-date';
import { useSessionContext } from '@/lib/session-context';

type CreditsNoteProps = {
  credits?: ContentCredits;
  creditLimit: boolean;
  onCheck?: () => void;
  checking: boolean;
};

export function CreditsNote({ credits, creditLimit, onCheck, checking }: CreditsNoteProps) {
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
          {onCheck && (
            <div>
              <Button variant="secondary" loading={checking} onClick={onCheck}>
                Check credits again
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
