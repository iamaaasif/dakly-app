'use client';
import dynamic from 'next/dynamic';

import { PageHeader } from '@dakly/ui/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import { agentHref, agentTabs, type AgentTab, type AgentView } from '../agent-tabs';
import { agentViewSchema } from '../agent-view-schema';
import { useLeaveGuard } from '../hooks/use-leave-guard';
import { AddKnowledgeLink } from './add-knowledge-link';
import { GoLiveProgressBanner } from './go-live-progress-banner';
import { useSessionContext } from '@/lib/session-context';
import { useUrlQuery, useUrlRouter } from '@/lib/use-url-query';

// Only the open tab is used, so each tab loads when it is first shown.
const AdsTab = dynamic(() => import('./ads-tab').then((m) => m.AdsTab));
const AgentSettingsTab = dynamic(() =>
  import('./agent-settings-tab').then((m) => m.AgentSettingsTab),
);
const FeedbackTab = dynamic(() => import('./feedback-tab').then((m) => m.FeedbackTab));
const GoLivePanel = dynamic(() => import('./go-live-panel').then((m) => m.GoLivePanel));
const KnowledgeTab = dynamic(() => import('./knowledge-tab').then((m) => m.KnowledgeTab));
const TestAgentTab = dynamic(() => import('./test-agent-tab').then((m) => m.TestAgentTab));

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
