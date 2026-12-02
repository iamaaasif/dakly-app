'use client';
import { MessageSquareText, Plus, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';
import { Button } from '@dakly/ui/button';
import { EmptyState } from '@dakly/ui/empty-state';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';
import { Tabs, TabsList, TabsTrigger, TabCount } from '@dakly/ui/tabs';

import { useSyncWhatsAppTemplates, useWhatsAppTemplates } from '../api/whatsapp-templates';
import { TemplateCard } from './template-card';
import { TemplateFormDialog } from './template-form-dialog';
import { useSessionContext } from '@/lib/session-context';

const tabs = [
  { value: 'all', label: 'All', statuses: null },
  { value: 'approved', label: 'Approved', statuses: ['approved'] },
  { value: 'pending', label: 'In review', statuses: ['pending'] },
  { value: 'rejected', label: 'Rejected', statuses: ['rejected'] },
] as const;

function inTab(template: WhatsAppTemplate, statuses: readonly string[] | null) {
  return !statuses || statuses.includes(template.status);
}

export function WhatsAppTemplatesScreen() {
  const { data: session } = useSessionContext();
  const canEdit = Boolean(session?.currentStore?.canEditStoreSettings);
  const templates = useWhatsAppTemplates();
  const sync = useSyncOnOpen(canEdit);
  const params = useSearchParams();
  const [editing, setEditing] = useState<WhatsAppTemplate | 'new' | null>(null);
  const tab = tabs.find(({ value }) => value === params.get('status')) ?? tabs[0];
  const items = templates.data?.items ?? [];
  return (
    <main className="space-y-6 p-4 md:p-8">
      <Header canEdit={canEdit} sync={sync} onNew={() => setEditing('new')} />
      <StatusTabs items={items} active={tab.value} />
      <TemplatesBody templates={templates} tab={tab} onFix={canEdit ? setEditing : undefined} />
      {editing ? (
        <TemplateFormDialog
          template={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </main>
  );
}

function TemplatesBody({
  templates,
  tab,
  onFix,
}: {
  templates: ReturnType<typeof useWhatsAppTemplates>;
  tab: (typeof tabs)[number];
  onFix: ((template: WhatsAppTemplate) => void) | undefined;
}) {
  if (templates.isPending) return <Skeleton className="h-40 w-full max-w-3xl" />;
  if (templates.error)
    return (
      <QueryError message={templates.error.message} onRetry={() => void templates.refetch()} />
    );
  const items = templates.data.items;
  return (
    <TemplateList
      items={items.filter((template) => inTab(template, tab.statuses))}
      empty={items.length === 0}
      onFix={onFix}
    />
  );
}

// Meta reviews on its own time, so opening the page reads Meta once.
function useSyncOnOpen(canEdit: boolean) {
  const sync = useSyncWhatsAppTemplates();
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || !canEdit) return;
    opened.current = true;
    sync.mutate();
  }, [canEdit, sync]);
  return sync;
}

function Header({
  canEdit,
  sync,
  onNew,
}: {
  canEdit: boolean;
  sync: ReturnType<typeof useSyncWhatsAppTemplates>;
  onNew: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/integrations" className="text-sm text-action underline">
            Integrations
          </Link>
          <h1 className="text-page font-bold tracking-tight">WhatsApp message templates</h1>
          <p className="mt-1 max-w-2xl text-sm text-text-muted">
            WhatsApp needs Meta to approve a message before you can send it to customers who have
            not written to you in the last 24 hours. Approval usually takes a few minutes to a day.
          </p>
        </div>
        {canEdit ? (
          <div className="flex gap-2">
            <Button variant="secondary" loading={sync.isPending} onClick={() => sync.mutate()}>
              <RefreshCw aria-hidden="true" size={16} /> Refresh from Meta
            </Button>
            <Button onClick={onNew}>
              <Plus aria-hidden="true" size={16} /> New template
            </Button>
          </div>
        ) : null}
      </div>
      {sync.error ? (
        <p role="alert" className="rounded-md bg-danger-soft p-3 text-sm text-danger">
          {sync.error.message}
        </p>
      ) : null}
    </>
  );
}

function StatusTabs({ items, active }: { items: WhatsAppTemplate[]; active: string }) {
  const router = useRouter();
  const pathname = usePathname();
  return (
    <Tabs
      value={active}
      onValueChange={(value) =>
        router.replace(value === 'all' ? pathname : `${pathname}?status=${value}`)
      }
    >
      <TabsList aria-label="Template status">
        {tabs.map(({ value, label, statuses }) => (
          <TabsTrigger key={value} value={value}>
            {label}
            <TabCount>{items.filter((item) => inTab(item, statuses)).length}</TabCount>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

function TemplateList({
  items,
  empty,
  onFix,
}: {
  items: WhatsAppTemplate[];
  empty: boolean;
  onFix: ((template: WhatsAppTemplate) => void) | undefined;
}) {
  if (items.length === 0)
    return (
      <EmptyState
        icon={MessageSquareText}
        title={empty ? 'No templates yet' : 'No templates in this tab'}
        description={
          empty
            ? 'Write your first message and send it to Meta for approval.'
            : 'Pick another tab to see the rest.'
        }
      />
    );
  return (
    <ul className="max-w-3xl space-y-3">
      {items.map((template) => (
        <li key={template.id}>
          <TemplateCard template={template} onFix={onFix && (() => onFix(template))} />
        </li>
      ))}
    </ul>
  );
}
