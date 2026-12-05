import { MessageSquare } from 'lucide-react';

import type { ContactListItemResponse } from '@dakly/contracts/contacts';
import { bdMobileSchema } from '@dakly/contracts/phone';

import { formatPhone } from '@/lib/format-phone';

type CustomerWhatsAppNumberProps = {
  customer: ContactListItemResponse;
  canChat?: boolean;
};

export function CustomerWhatsAppNumber({ customer, canChat }: CustomerWhatsAppNumberProps) {
  const number = customer.whatsappPhone ?? customer.phone;
  if (!number) return <span className="text-text-subtle">No number</span>;
  const label = formatPhone(number);
  const phone = bdMobileSchema.safeParse(number).data;
  if (!canChat || !phone || !customer.consentedChannels.includes('whatsapp'))
    return <span className="font-mono tracking-tight">{label}</span>;
  return (
    <a
      href={`https://wa.me/88${phone}`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open WhatsApp for ${customer.name ?? 'customer'} at ${label}`}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-sm font-mono text-action underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
    >
      <MessageSquare aria-hidden="true" className="size-4 shrink-0" />
      {label}
    </a>
  );
}
