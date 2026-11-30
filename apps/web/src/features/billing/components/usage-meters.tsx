import type { UsageMeter } from '@dakly/contracts/billing';
import { formatCount } from '@dakly/contracts/money';
import { cn } from '@dakly/ui/cn';

export const usageLabels: Record<UsageMeter['key'], string> = {
  customers: 'Customers',
  seats: 'Team members',
  automations: 'Automations',
  ai_conversation: 'AI chat credits',
  ai_content: 'AI content credits',
  ai_ask: 'Ask Dakly AI',
  ai_scan: 'Khata pages read',
};

export function UsageBar({
  value,
  max,
  label,
  className,
}: {
  value: number;
  max: number;
  label: string;
  className?: string;
}) {
  const progress = Math.min(value, max);
  const percent = max > 0 ? (progress / max) * 100 : 0;
  return (
    <div
      role={max > 0 ? 'progressbar' : undefined}
      aria-label={max > 0 ? label : undefined}
      aria-valuemax={max > 0 ? max : undefined}
      aria-valuenow={max > 0 ? progress : undefined}
      className="h-2 min-w-0 overflow-hidden rounded-full bg-border"
    >
      <div
        className={cn('h-full rounded-full bg-inverse', className)}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

export function Meter({ meter }: { meter: UsageMeter }) {
  const { used, allowance, key, isUnlimited } = meter;
  const label = usageLabels[key];
  const nearLimit = !isUnlimited && allowance > 0 && used >= allowance * 0.8;
  return (
    <li className="grid items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(64px,3fr)_minmax(105px,auto)]">
      <div>
        <p className="text-sm font-semibold">{label}</p>
        {nearLimit && (
          <p className="mt-1 text-xs text-warning">
            {used >= allowance ? 'You have used all of it.' : 'Almost at your limit.'}
          </p>
        )}
      </div>
      <UsageBar
        value={used}
        max={isUnlimited ? 0 : allowance}
        label={label}
        className={nearLimit ? 'bg-warning' : undefined}
      />
      <p className="text-sm text-text-muted tabular-nums sm:text-end">
        {isUnlimited
          ? `${formatCount(used)} · Unlimited`
          : allowance
            ? `${formatCount(used)} of ${formatCount(allowance)}`
            : `${formatCount(used)} · Not in your plan`}
      </p>
    </li>
  );
}
