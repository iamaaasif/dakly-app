import dynamic from 'next/dynamic';

import type { AnalyticsOverviewResponse, AnalyticsView } from '@dakly/contracts/analytics';
import type { AttributionSettingsResponse } from '@dakly/contracts/stores';
import { cn } from '@dakly/ui/cn';

import { AnalyticsAiVersions } from './analytics-ai-versions';
import { AnalyticsHeadline } from './analytics-headline';
import { AnalyticsKeyFigures } from './analytics-key-figures';
import { AnalyticsOverviewTab } from './analytics-overview-tab';
import { AnalyticsRecalculatingBanner } from './analytics-recalculating-banner';

// Only the open tab is shown, so the others load when chosen.
const AnalyticsAiAgentTab = dynamic(() =>
  import('./analytics-ai-agent-tab').then((m) => m.AnalyticsAiAgentTab),
);
const AnalyticsAutomationsTab = dynamic(() =>
  import('./analytics-automations-tab').then((m) => m.AnalyticsAutomationsTab),
);
const AnalyticsCampaignsTab = dynamic(() =>
  import('./analytics-campaigns-tab').then((m) => m.AnalyticsCampaignsTab),
);
const AnalyticsChannelsTab = dynamic(() =>
  import('./analytics-channels-tab').then((m) => m.AnalyticsChannelsTab),
);
const AnalyticsProfitTab = dynamic(() =>
  import('./analytics-profit-tab').then((m) => m.AnalyticsProfitTab),
);
const AnalyticsSocialTab = dynamic(() =>
  import('./analytics-social-tab').then((m) => m.AnalyticsSocialTab),
);

type Props = {
  data: AnalyticsOverviewResponse;
  view: AnalyticsView;
  attribution: AttributionSettingsResponse | undefined;
  onOpenCounting: () => void;
};

export function AnalyticsReport({ data, view, attribution, onOpenCounting }: Props) {
  const isRebuilding = attribution?.rebuilding === true;
  return (
    <>
      {attribution && isRebuilding && <AnalyticsRecalculatingBanner settings={attribution} />}
      <div className={cn('space-y-6', isRebuilding && 'opacity-60')} aria-busy={isRebuilding}>
        <AnalyticsKeyFigures
          data={data}
          view={view}
          windowDays={attribution?.windowDays}
          onOpenCounting={onOpenCounting}
        />
        {view.tab === 'overview' && <AnalyticsHeadline data={data} view={view} />}
        <TabContent data={data} view={view} />
      </div>
    </>
  );
}

function TabContent({ data, view }: Pick<Props, 'data' | 'view'>) {
  if (view.tab === 'campaigns')
    return <AnalyticsCampaignsTab view={view} timeZone={data.timeZone} />;
  if (view.tab === 'automations') return <AnalyticsAutomationsTab view={view} />;
  if (view.tab === 'channels') return <AnalyticsChannelsTab view={view} />;
  if (view.tab === 'ai-agent')
    return (
      <>
        <AnalyticsAiAgentTab view={view} />
        <AnalyticsAiVersions period={view.period} />
      </>
    );
  if (view.tab === 'profit') return <AnalyticsProfitTab view={view} />;
  if (view.tab === 'social') return <AnalyticsSocialTab view={view} timeZone={data.timeZone} />;
  return <AnalyticsOverviewTab data={data} view={view} />;
}
