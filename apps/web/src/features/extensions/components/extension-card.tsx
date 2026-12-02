import { ChevronRight } from 'lucide-react';
import Link from 'next/link';

import { Badge } from '@dakly/ui/badge';
import { Switch } from '@dakly/ui/switch';

import type { ExtensionCard as ExtensionCardData } from './extension-catalog';

export function ExtensionCard({
  card,
  on,
  canChange,
  saving,
  onToggle,
}: {
  card: ExtensionCardData;
  on: boolean;
  canChange: boolean;
  saving: boolean;
  onToggle: (on: boolean) => void;
}) {
  const titleId = `extension-${card.name}`;
  return (
    <div
      className="flex flex-wrap items-center gap-3 py-4 sm:flex-nowrap sm:gap-4"
      aria-labelledby={titleId}
      role="group"
    >
      <div className="basis-full sm:min-w-0 sm:flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 id={titleId} className="text-base font-semibold">
            {card.title}
          </h3>
          <StatusBadge on={on} />
        </div>
        <p className="mt-1 text-sm text-text-muted">{card.description}</p>
        <p className="mt-1 text-xs text-text-muted">Adds: {card.adds}</p>
      </div>
      <OpenLink href={card.href} enabled={on} />
      <Switch
        checked={on}
        disabled={!canChange || saving}
        onCheckedChange={onToggle}
        id={`${titleId}-switch`}
        aria-labelledby={titleId}
      />
    </div>
  );
}

function StatusBadge({ on }: { on: boolean }) {
  return on ? <Badge variant="success">On</Badge> : <Badge>Off</Badge>;
}

function OpenLink({ href, enabled }: { href: string; enabled: boolean }) {
  return (
    <Link
      href={href}
      aria-disabled={!enabled}
      tabIndex={enabled ? undefined : -1}
      className="inline-flex min-h-10 items-center gap-1 rounded-md border border-input-border px-4 text-sm font-semibold hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus aria-disabled:pointer-events-none aria-disabled:opacity-50"
    >
      Open
      <ChevronRight size={16} aria-hidden="true" />
    </Link>
  );
}
