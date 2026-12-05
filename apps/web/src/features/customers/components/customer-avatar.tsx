import type { ContactListItemResponse } from '@dakly/contracts/contacts';
import { Badge } from '@dakly/ui/badge';

import { customerTypePill } from '../customer-labels';
import { initialsOf } from '@/lib/initials';

// Initials sit on a soft tint picked from the name, so the same person keeps the same colour.
const avatarTints = [
  'bg-primary-soft text-action-hover',
  'bg-info-soft text-info',
  'bg-success-soft text-success',
  'bg-ai-soft text-ai-text',
  'bg-warning-soft text-warning',
  'bg-danger-soft text-danger',
];

export function Avatar({ name }: { name: string | null }) {
  const label = name ?? 'No name';
  const tint =
    avatarTints[[...label].reduce((sum, char) => sum + char.charCodeAt(0), 0) % avatarTints.length];
  return (
    <span
      aria-hidden="true"
      className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${tint}`}
    >
      {initialsOf(label)}
    </span>
  );
}

export function TypePill({ customer }: { customer: ContactListItemResponse }) {
  const { label, variant } = customerTypePill(customer);
  return (
    <Badge variant={variant} className="whitespace-nowrap">
      {label}
    </Badge>
  );
}
