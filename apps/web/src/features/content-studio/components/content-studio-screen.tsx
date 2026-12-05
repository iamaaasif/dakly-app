'use client';

import { contentStudioViewSchema, type ContentStudioView } from '../content-studio-view';
import { BrandProfileTab } from './brand-profile-tab';
import { ContentStudioTabs } from './content-studio-tabs';
import { CreateTab } from './create-tab';
import { CreditsMeter } from './credits-meter';
import { LibraryTab } from './library-tab';
import { useUrlQuery } from '@/lib/use-url-query';

export function ContentStudioScreen(initial: { view: ContentStudioView }) {
  const { view } = useUrlQuery(initial, (raw) => {
    const parsed = contentStudioViewSchema.safeParse(raw);
    return parsed.success ? { view: parsed.data } : undefined;
  });
  return (
    <main className="space-y-6 p-4 md:p-8">
      <header className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h1 className="text-page font-bold tracking-tight">AI Content Studio</h1>
          <p className="mt-1 text-text-muted">
            Write posts, messages and product descriptions in Bangla or English, in your shop’s
            voice. Then post, send or save them.
          </p>
        </div>
        <CreditsMeter />
      </header>
      <ContentStudioTabs tab={view.tab} />
      {view.tab === 'create' && <CreateTab key={view.starter} starter={view.starter} />}
      {view.tab === 'library' && <LibraryTab view={view} />}
      {view.tab === 'brand' && <BrandProfileTab />}
    </main>
  );
}
