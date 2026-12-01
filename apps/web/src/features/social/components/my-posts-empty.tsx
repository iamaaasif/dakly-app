import { Plus, Send } from 'lucide-react';
import Link from 'next/link';

import { buttonVariants } from '@dakly/ui/button';

export function MyPostsEmpty({ canEdit }: { canEdit: boolean }) {
  return (
    <section
      aria-label="No posts yet"
      className="flex min-h-96 flex-col items-center justify-center gap-2 rounded-lg border border-border bg-surface px-6 py-16 text-center"
    >
      <Send aria-hidden="true" size={96} strokeWidth={1} className="text-text-subtle" />
      <h2 className="mt-4 text-lg font-medium">No Social Post Created Yet</h2>
      <p className="text-sm text-text-muted">Once you create the posts will be visible here.</p>
      {canEdit && (
        <Link href="/social/posts/new" className={buttonVariants({ className: 'mt-4' })}>
          <Plus aria-hidden="true" size={16} strokeWidth={1.75} /> Create Post
        </Link>
      )}
    </section>
  );
}
