'use client';
import { PageHeader } from '@dakly/ui/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import {
  agentHref,
  agentTabs,
  agentViewSchema,
  type AgentTab,
  type AgentView,
} from '../agent-tabs';
import { useLeaveGuard } from '../hooks/use-leave-guard';
import { AdsTab } from './ads-tab';
import { AgentSettingsTab } from './agent-settings-tab';
import { FeedbackTab } from './feedback-tab';
import { GoLivePanel } from './go-live-panel';
import { GoLiveProgressBanner } from './go-live-progress-banner';
import { AddKnowledgeLink, KnowledgeTab } from './knowledge-tab';
import { TestAgentTab } from './test-agent-tab';
import { useSessionContext } from '@/lib/session-context';
import { useUrlQuery, useUrlRouter } from '@/lib/use-url-query';

const tabLabels: Record<AgentTab, string> = {
  knowledge: 'Knowledge',
  settings: 'Settings',
  feedback: 'Feedback',
  ads: 'Ads',
  test: 'Test the Agent',
  'go-live': 'Go live',
};

export function AiAgentScreen({ view: initial }: { view: AgentView }) {
  const view = useUrlQuery(initial, (raw) => agentViewSchema.safeParse(raw).data);
  const router = useUrlRouter();
  const store = useSessionContext().data?.currentStore;
  const { dirty: settingsDirty, setDirty, guard, leave } = useLeaveGuard();
  const canEdit = Boolean(store?.canEditStoreSettings);
  return (
    <main className="space-y-4 p-4 md:p-6">
      <PageHeader
        title="Sales Agent"
        description="Every order from Messenger, Instagram, WhatsApp and calls — from first question to money in hand."
        actions={view.tab === 'knowledge' && canEdit ? <AddKnowledgeLink /> : null}
      />
      {view.tab === 'go-live' ? null : <GoLiveProgressBanner />}
      <Tabs
        value={view.tab}
        onValueChange={(next) => {
          const tab = agentTabs.find((each) => each === next);
          if (tab) guard(() => router.push(agentHref({ tab })));
        }}
      >
        <TabsList aria-label="AI agent sections">
          {agentTabs.map((name) => (
            <TabsTrigger key={name} value={name}>
              {tabLabels[name]}
              {name === 'settings' && settingsDirty ? <UnsavedDot /> : null}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="knowledge">
          <KnowledgeTab canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="settings">
          <AgentSettingsTab canEdit={canEdit} onDirtyChange={setDirty} leave={leave} />
        </TabsContent>
        <TabsContent value="feedback">
          <FeedbackTab
            filter={view.feedback ?? 'all'}
            canFix={Boolean(store?.canEditChats)}
            canReviewSuggestions={canEdit}
            onFilterChange={(feedback) => router.replace(agentHref({ tab: 'feedback', feedback }))}
          />
        </TabsContent>
        <TabsContent value="ads">
          <AdsTab canEdit={Boolean(store?.canEditProducts)} />
        </TabsContent>
        <TabsContent value="test">
          <TestAgentTab canEdit={canEdit} />
        </TabsContent>
        <TabsContent value="go-live">
          <GoLivePanel canEdit={canEdit} />
        </TabsContent>
      </Tabs>
    </main>
  );
}

function UnsavedDot() {
  return (
    <>
      <span aria-hidden="true" className="ml-1.5 size-2 rounded-full bg-warning" />
      <span className="sr-only"> (unsaved changes)</span>
    </>
  );
}
