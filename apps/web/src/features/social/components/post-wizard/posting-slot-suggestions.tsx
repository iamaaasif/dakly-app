import { useFormContext } from 'react-hook-form';

import type { CreatePostInput } from '@dakly/contracts/social';

import { usePostingSlots } from '../../api/get-posting-slots';
import type { SocialAccount } from '../../api/get-social-accounts';
import { formatWeekdayAtTime } from '@/lib/format-date';

export function PostingSlotSuggestions({ accounts }: { accounts: SocialAccount[] }) {
  const { watch } = useFormContext<CreatePostInput>();
  const targets = watch('targets');
  const selected = accounts.filter(
    ({ id, status }) =>
      status !== 'needs_reconnect' &&
      targets.some(({ channelConnectionId }) => channelConnectionId === id),
  );
  if (!selected.length) return null;

  return (
    <section className="space-y-2" aria-label="Next open times">
      <h3 className="text-sm font-semibold">Next open times</h3>
      <ul className="space-y-2">
        {selected.map((account) => (
          <li key={account.id} className="rounded-lg border border-border bg-surface p-3 text-sm">
            <p className="font-medium">{account.displayName}</p>
            <AccountOpenTimes accountId={account.id} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function AccountOpenTimes({ accountId }: { accountId: string }) {
  const { data, isError, isPending } = usePostingSlots(accountId);
  if (isPending) return <p className="text-text-muted">Loading open times</p>;
  if (isError) return <p className="text-text-muted">Could not load open times</p>;
  const times = data.nextOpenTimes ?? [];
  if (!times.length) return <p className="text-text-muted">No weekly times set</p>;
  return (
    <ul className="mt-1 space-y-1 text-text-muted">
      {times.map((time) => (
        <li key={time}>
          <time dateTime={time}>{formatWeekdayAtTime(time, data.timeZone)}</time>
        </li>
      ))}
    </ul>
  );
}
