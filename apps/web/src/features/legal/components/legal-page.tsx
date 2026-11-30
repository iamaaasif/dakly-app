import type { ReactNode } from 'react';

import { webSupportWhatsapp } from '@/platform/config/env';

export type LegalSection = { heading: string; body: ReactNode };

export function LegalPage({
  title,
  updated,
  intro,
  sections,
}: {
  title: string;
  updated: string;
  intro: string;
  sections: LegalSection[];
}) {
  const support = webSupportWhatsapp();
  return (
    <main className="min-h-screen bg-background px-4 py-8 text-text md:py-12">
      <article className="mx-auto max-w-3xl rounded-lg border border-border bg-surface p-5 md:p-8">
        <p className="text-text-muted">Dakly</p>
        <h1 className="mt-1 text-2xl font-semibold">{title}</h1>
        <p className="mt-1 text-text-muted">Last updated {updated}</p>
        <p className="mt-4">{intro}</p>
        {sections.map((section) => (
          <section key={section.heading} className="mt-6">
            <h2 className="text-lg font-semibold">{section.heading}</h2>
            <div className="mt-2 space-y-2 text-text-secondary">{section.body}</div>
          </section>
        ))}
        <section className="mt-6">
          <h2 className="text-lg font-semibold">Contact</h2>
          <p className="mt-2 text-text-secondary">
            Write to Dakly support on WhatsApp at{' '}
            <a href={support.url} className="text-action underline">
              {support.phone}
            </a>
            .
          </p>
        </section>
      </article>
    </main>
  );
}
