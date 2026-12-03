import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useStoreClosure } from '../api/store-closure';

type Props = { canExport: boolean; support: { url: string; phone: string } };

export function ShopSuspensionNotice({ canExport, support }: Props) {
  const pathname = usePathname();
  const { data: closure } = useStoreClosure();
  if (closure?.status !== 'suspended') return null;
  return (
    <section aria-label="Shop suspension" className="border-b border-danger px-4 py-3">
      <div role="status">
        <p className="font-semibold text-danger">This shop is suspended</p>
        {closure.suspendedReason ? (
          <p className="wrap-break-word">{closure.suspendedReason}</p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-x-4">
        <a className="inline-flex min-h-10 items-center text-action underline" href={support.url}>
          Dakly support on WhatsApp · {support.phone}
        </a>
        {canExport && pathname !== '/settings/closure' ? (
          <Link
            href="/settings/closure"
            className="inline-flex min-h-10 items-center text-action underline"
          >
            Export shop data
          </Link>
        ) : null}
      </div>
    </section>
  );
}
