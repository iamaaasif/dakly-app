import type { UsageMeter } from '@dakly/contracts/billing';
import { formatCount } from '@dakly/contracts/money';
import { cn } from '@dakly/ui/cn';

const labels: Record<UsageMeter['key'], string> = {
  customers: 'Customers',
  seats: 'Team members',
  automations: 'Automations',
  ai_conversation: 'AI chat replies',
  ai_content: 'AI content credits',
  ai_ask: 'Ask Dakly AI',
  ai_scan: 'Khata pages read',
};

export function UsageMeters({ meters }: { meters: UsageMeter[] }) {
  return (
    <div className="grid gap-x-8 gap-y-6 md:grid-cols-3">
      {meters.map((meter) => (
        <Meter key={meter.key} meter={meter} />
      ))}
    </div>
  );
}

export function Meter({ meter }: { meter: UsageMeter }) {
  const { used, allowance, isUnlimited } = meter;
  const label = labels[meter.key];
  if (isUnlimited)
    return (
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold">{label}</p>
        <p className="text-sm text-text-muted">{formatCount(used)} · Unlimited</p>
      </div>
    );
  const percent = allowance ? Math.min(100, Math.round((used / allowance) * 100)) : 0;
  const nearLimit = allowance > 0 && percent >= 80;
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <p className="font-semibold">{label}</p>
        <p className="text-sm text-text-muted">
          {allowance
            ? `${formatCount(used)} of ${formatCount(allowance)}`
            : `${formatCount(used)} · Not in your plan`}
        </p>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={allowance}
        aria-valuenow={Math.min(used, allowance)}
        className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
      >
        <div
          className={cn('h-full rounded-full', nearLimit ? 'bg-warning' : 'bg-action')}
          style={{ width: `${percent}%` }}
        />
      </div>
      <p className={cn('text-sm', nearLimit ? 'text-warning' : 'text-text-muted')}>
        {note(used, allowance, percent)}
      </p>
    </div>
  );
}

function note(used: number, allowance: number, percent: number): string {
  if (percent >= 100) return 'You have used all of it.';
  if (percent >= 80) return 'Almost at your limit.';
  return allowance ? `${formatCount(allowance - used)} left` : '';
}
