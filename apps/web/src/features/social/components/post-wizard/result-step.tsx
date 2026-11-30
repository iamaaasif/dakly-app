import { Calendar, Check, Plus } from 'lucide-react';
import Link from 'next/link';

import { Button, buttonVariants } from '@dakly/ui/button';

export type PostResult = { kind: 'live'; pageNames: string } | { kind: 'scheduled'; when: string };

type ResultStepProps = { result: PostResult; onCreateAnother: () => void };

export function ResultStep({ result, onCreateAnother }: ResultStepProps) {
  const live = result.kind === 'live';
  return (
    <main className="p-4 md:p-8">
      <section className="rounded-2xl mx-auto max-w-[1264px] border border-border bg-surface px-6 py-10 text-center">
        <span className="mx-auto grid size-16 place-items-center rounded-full bg-success-soft text-success">
          <Check aria-hidden="true" size={24} strokeWidth={2} />
        </span>
        <h1 className="mt-4 text-lg font-bold md:text-[1.5rem]">
          {live ? 'Your post is live' : 'Your post is scheduled'}
        </h1>
        <p className="mx-auto mt-2 max-w-md text-text-secondary">
          {live
            ? `It’s on ${result.pageNames} now.`
            : `It will go out on ${result.when}. You can change it in the calendar.`}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/social/posts?tab=calendar"
            className={buttonVariants({ variant: 'secondary' })}
          >
            <Calendar aria-hidden="true" size={16} strokeWidth={1.75} /> View in calendar
          </Link>
          <Button className="bg-inverse hover:bg-brand-dark" onClick={onCreateAnother}>
            <Plus aria-hidden="true" size={16} strokeWidth={1.75} /> Create another post
          </Button>
        </div>
      </section>
    </main>
  );
}
