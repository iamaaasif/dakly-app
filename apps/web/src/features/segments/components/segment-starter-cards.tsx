import Link from 'next/link';

import { buttonVariants } from '@dakly/ui/button';

import { useSegmentCount } from '../api/segment-count';
import { segmentStarterKeys, segmentStarters, type SegmentStarter } from '../segment-starters';
import { segmentsHref } from '../segments-view';
import { pluralize } from '@/lib/pluralize';

export function SegmentStarterCards() {
  return (
    <section
      aria-label="Starter segments"
      className="mx-auto grid w-full max-w-xl gap-3 sm:grid-cols-2"
    >
      {segmentStarterKeys.map((starter) => (
        <SegmentStarterCard key={starter} starter={starter} />
      ))}
    </section>
  );
}

function SegmentStarterCard({ starter }: { starter: SegmentStarter }) {
  const { name, description, rules } = segmentStarters[starter];
  const count = useSegmentCount(rules);
  let label = count.error ? 'Count unavailable' : 'Counting contacts…';
  if (count.data) label = pluralize(count.data.count, 'contact');

  return (
    <article className="flex flex-col items-start gap-2 rounded-lg border border-border p-4 text-left">
      <h3 className="font-semibold">{name}</h3>
      <p className="text-sm text-text-muted">{description}</p>
      <p aria-live="polite" className="text-sm text-text-muted">
        {label}
      </p>
      <Link
        href={segmentsHref({ status: 'all', edit: 'new', starter })}
        className={buttonVariants({ variant: 'secondary', className: 'mt-auto' })}
      >
        Use {name.toLowerCase()}
      </Link>
    </article>
  );
}
