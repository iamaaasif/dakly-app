import { Phone } from 'lucide-react';

import type { ContactResponse } from '@dakly/contracts/contacts';
import { bdMobileSchema } from '@dakly/contracts/phone';

import { customerPhone } from '../customer-labels';

type CustomerCardPhoneProps = {
  customer: Pick<ContactResponse, 'name' | 'phone'>;
  canCall: boolean;
};

export function CustomerCardPhone({ customer, canCall }: CustomerCardPhoneProps) {
  const label = customerPhone(customer);
  const phone = canCall ? bdMobileSchema.safeParse(customer.phone).data : undefined;
  if (!phone) return <p className="font-mono text-text-muted">{label}</p>;
  return (
    <p>
      <a
        href={`tel:+88${phone}`}
        aria-label={`Call ${customer.name ?? 'customer'} at ${label}`}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-sm font-mono text-action underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      >
        <Phone aria-hidden="true" className="size-4 shrink-0" />
        {label}
      </a>
    </p>
  );
}
