import { Calendar, Send } from 'lucide-react';
import { useFormContext } from 'react-hook-form';

import type { CreatePostInput } from '@dakly/contracts/social';
import { Checkbox } from '@dakly/ui/checkbox';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';

import type { SocialAccount } from '../../api/get-social-accounts';
import { accountTypeLabels } from '../../social-labels';
import { NetworkIcon } from '../network-icon';
import type { PublishMode, PublishTime } from './use-publish-time';
import { pluralize } from '@/lib/pluralize';

type PublishStepProps = { accounts: SocialAccount[]; publishTime: PublishTime };

export function PublishStep({ accounts, publishTime }: PublishStepProps) {
  return (
    <div className="space-y-8">
      <section aria-labelledby="post-to" className="space-y-3">
        <h2 id="post-to" className="text-sm font-semibold">
          Post to
        </h2>
        <ul className="space-y-3">
          {accounts
            .filter(({ kind }) => kind === 'facebook_page')
            .map((account) => (
              <li key={account.id}>
                <PageChoice account={account} />
              </li>
            ))}
        </ul>
      </section>
      <WhenChoice publishTime={publishTime} />
    </div>
  );
}

function PageChoice({ account }: { account: SocialAccount }) {
  const { watch, setValue } = useFormContext<CreatePostInput>();
  const targets = watch('targets');
  const checked = targets.some(({ channelConnectionId }) => channelConnectionId === account.id);
  const expired = account.status === 'needs_reconnect';
  const toggle = (on: boolean) =>
    setValue(
      'targets',
      on
        ? [...targets, { channelConnectionId: account.id, captionOverride: null }]
        : targets.filter(({ channelConnectionId }) => channelConnectionId !== account.id),
      { shouldDirty: true },
    );
  return (
    <label
      className={cn(
        'flex min-h-14 items-center gap-3 rounded-lg border bg-surface p-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus',
        expired ? 'cursor-default opacity-70' : 'cursor-pointer',
        checked ? 'border-2 border-inverse' : 'border-border',
      )}
    >
      <Checkbox
        checked={checked}
        disabled={expired}
        onCheckedChange={(value) => toggle(value === true)}
        aria-label={`Post to ${account.displayName}`}
        className="data-[state=checked]:border-inverse data-[state=checked]:bg-inverse"
      />
      <NetworkIcon kind={account.kind} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-semibold">{account.displayName}</span>
        <span className={cn('block text-xs', expired ? 'text-danger' : 'text-text-muted')}>
          {expired
            ? 'Access expired'
            : `${accountTypeLabels[account.kind]}${account.followerCount === null ? '' : ` · ${pluralize(account.followerCount, 'follower')}`}`}
        </span>
      </span>
    </label>
  );
}

const choices: { value: PublishMode; label: string; hint: string; Icon: typeof Send }[] = [
  { value: 'now', label: 'Post now', hint: 'Goes live in a few seconds', Icon: Send },
  { value: 'time', label: 'Choose a time', hint: 'Pick any day and time', Icon: Calendar },
];

function WhenChoice({ publishTime }: { publishTime: PublishTime }) {
  const { mode, setMode, date, setDate, time, setTime, invalid } = publishTime;
  return (
    <fieldset className="space-y-3">
      <legend className="mb-3 text-sm font-semibold">When?</legend>
      {choices.map(({ value, label, hint, Icon }) => (
        <label
          key={value}
          className={cn(
            'flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border bg-surface p-3 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus',
            mode === value ? 'border-2 border-inverse' : 'border-border',
          )}
        >
          <input
            type="radio"
            name="when"
            checked={mode === value}
            onChange={() => setMode(value)}
            className="size-5 accent-inverse"
          />
          <Icon aria-hidden="true" size={18} strokeWidth={1.75} className="text-text-secondary" />
          <span>
            <span className="block text-sm font-semibold">{label}</span>
            <span className="block text-xs text-text-muted">{hint}</span>
          </span>
        </label>
      ))}
      {mode === 'time' && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            type="date"
            aria-label="Schedule date"
            value={date}
            aria-invalid={invalid}
            onChange={(event) => setDate(event.target.value)}
            className="min-h-12"
          />
          <Input
            type="time"
            aria-label="Schedule time"
            value={time}
            aria-invalid={invalid}
            onChange={(event) => setTime(event.target.value)}
            className="min-h-12"
          />
          {invalid && (
            <p role="alert" className="text-sm text-danger sm:col-span-2">
              Pick a day and time that is still ahead.
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}
