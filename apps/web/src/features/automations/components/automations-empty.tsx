'use client';

import { Workflow } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import type { TemplateKey } from '@dakly/contracts/automations/templates';
import type { SessionContext } from '@dakly/contracts/sessions';
import { buttonVariants } from '@dakly/ui/button';
import { EmptyState } from '@dakly/ui/empty-state';

import { useCreateAutomation } from '../api/automation-actions';
import { workflowTemplates } from '../workflow-library';
import { TemplateCard } from './workflow-template-card';

const starterRequirements: Partial<Record<TemplateKey, string>> = {
  comment_to_dm_price: 'Needs a connected Facebook Page or Instagram account.',
  price_question_in_chat: 'Needs a connected Messenger or Instagram inbox.',
  order_intent_follow_up: 'Needs a connected Messenger or Instagram inbox.',
};
const starters = workflowTemplates.filter(({ key }) => starterRequirements[key]);

type Props = {
  store?: Pick<
    NonNullable<SessionContext['currentStore']>,
    'canEditAutomations' | 'canViewStoreSettings' | 'canEditStoreSettings'
  > | null;
};

export function AutomationsEmpty({ store }: Props) {
  const router = useRouter();
  const action = useCreateAutomation();
  const canEdit = store?.canEditAutomations === true;
  const canManageIntegrations = store?.canViewStoreSettings && store.canEditStoreSettings;
  return (
    <section
      aria-label="Start your first workflow"
      className="rounded-lg border border-border bg-surface"
    >
      <EmptyState
        icon={Workflow}
        title="You have no workflows yet"
        description={
          canEdit
            ? 'Start from one of these. Each comes with the trigger, timing and messages set up, and you can change anything before it runs.'
            : 'Workflows send messages on their own. Ask the shop owner to set one up.'
        }
        action={
          canEdit && canManageIntegrations ? (
            <Link href="/integrations" className={buttonVariants({ variant: 'secondary' })}>
              Manage connections
            </Link>
          ) : undefined
        }
        className="pb-6"
      />
      {canEdit && (
        <div className="space-y-3 px-4 pb-6 md:px-6">
          {action.error && (
            <p role="alert" className="text-danger">
              {action.error.message}
            </p>
          )}
          <div className="grid gap-3 lg:grid-cols-3">
            {starters.map((template) => (
              <TemplateCard
                key={template.key}
                template={template}
                connectionRequirement={starterRequirements[template.key]}
                inUse={false}
                pending={action.isPending}
                onUse={() =>
                  action.mutate(
                    { name: template.name, templateKey: template.key },
                    { onSuccess: (workflow) => router.push(`/automations/${workflow.id}/canvas`) },
                  )
                }
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
