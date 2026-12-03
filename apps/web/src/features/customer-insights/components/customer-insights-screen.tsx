'use client';
import { Lightbulb } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { customerInsightSources } from '@dakly/contracts/contacts';
import {
  MIN_INSIGHT_ORDERS,
  type CustomerInsightResponse,
  type CustomerInsightsResponse,
} from '@dakly/contracts/customer-insights';
import { formatCount } from '@dakly/contracts/money';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { EmptyState } from '@dakly/ui/empty-state';
import { PageHeader } from '@dakly/ui/page-header';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import { useCustomerInsights, useHideInsight } from '../api/customer-insights';
import {
  customerInsightsHref,
  insightViews,
  insightViewSchema,
  parseCustomerInsightsQuery,
  type CustomerInsightsQuery,
  type InsightView,
} from '../customer-insights-query';
import { InsightCampaignAction } from './insight-campaign-action';
import { InsightFiguresList, insightTitles } from './insight-figures';
import { InsightKpiCards } from './insight-kpi-cards';
import { InsightMethodDetails } from './insight-method-details';
import { formatDateSmart, formatDateTime, formatDayRange } from '@/lib/format-date';
import { useSessionContext } from '@/lib/session-context';

type Source = (typeof customerInsightSources)[number];

const sourceLabels: Record<Source, string> = {
  all: 'All',
  shopify: 'Shopify',
  facebook: 'Facebook',
  store: 'Store',
};

const viewLabels: Record<InsightView, string> = {
  top: 'Top',
  habits: 'Buying habits',
  products: 'Products',
  loyalty: 'Loyalty',
  places: 'Places',
};

const viewKinds: Record<Exclude<InsightView, 'top'>, CustomerInsightResponse['kind'][]> = {
  habits: ['due_to_reorder', 'best_time'],
  products: ['first_product_regulars'],
  loyalty: ['loyalty_steps'],
  places: ['places'],
};

export function CustomerInsightsScreen({ source, view }: CustomerInsightsQuery) {
  const router = useRouter();
  const insights = useCustomerInsights(source);
  const changeView = (next: string) =>
    router.push(
      customerInsightsHref({
        source,
        view: insightViewSchema.parse(next),
      }),
      { scroll: false },
    );
  return (
    <main className="mx-auto max-w-7xl space-y-5 p-4 md:p-8">
      <PageHeader
        title="Customer insights"
        description="What your orders say about who comes back, when, and from where."
        actions={
          <Link href="/customers" className="text-sm font-medium text-action hover:underline">
            All customers
          </Link>
        }
      />
      <Tabs
        value={source}
        activationMode="manual"
        onValueChange={(next) =>
          router.push(customerInsightsHref(parseCustomerInsightsQuery({ source: next, view })), {
            scroll: false,
          })
        }
      >
        <TabsList aria-label="Where the orders came from">
          {customerInsightSources.map((value) => (
            <TabsTrigger key={value} value={value}>
              {sourceLabels[value]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {insights.error ? (
        <QueryError
          message={insights.error.message}
          onRetry={() => void insights.refetch()}
          retryLabel="Retry"
        />
      ) : null}
      {insights.isPending ? <InsightsSkeleton /> : null}
      {insights.data ? (
        <InsightsResults
          data={insights.data}
          source={source}
          view={view}
          onViewChange={changeView}
        />
      ) : null}
    </main>
  );
}

function InsightsResults({
  data,
  source,
  view,
  onViewChange,
}: CustomerInsightsQuery & {
  data: CustomerInsightsResponse;
  onViewChange: (view: string) => void;
}) {
  if (!data.ready)
    return (
      <EmptyState
        icon={Lightbulb}
        title={`Insights appear after ${MIN_INSIGHT_ORDERS} orders`}
        description={`${formatCount(data.ordersInPeriod)} orders in the last 90 days so far.`}
        className="py-20"
      />
    );
  const visible =
    view === 'top'
      ? data.insights
      : data.insights.filter(({ kind }) => viewKinds[view].includes(kind));
  return (
    <>
      <p className="text-sm text-text-muted">
        {formatCount(data.ordersInPeriod)} orders,{' '}
        {data.periodStart && data.periodEnd ? formatDayRange(data.periodStart, data.periodEnd) : ''}
        . Rebuilt every night.
      </p>
      {data.kpis ? <InsightKpiCards kpis={data.kpis} orders={data.ordersInPeriod} /> : null}
      <Tabs value={view} onValueChange={onViewChange} activationMode="manual">
        <InsightGroupList />
        <TabsContent value={view}>
          {visible.length ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {visible.map((insight) => (
                <InsightCard
                  key={insight.id}
                  insight={insight}
                  source={source}
                  scheduledFor={
                    insight.kind === 'best_time' ? data.suggestedCampaignTime : undefined
                  }
                />
              ))}
            </div>
          ) : (
            <p role="status" className="py-10 text-center text-sm text-text-muted">
              {data.insights.length
                ? 'No insights in this group for the selected source.'
                : "The cards appear after tonight's update."}
            </p>
          )}
        </TabsContent>
      </Tabs>
    </>
  );
}

function InsightGroupList() {
  return (
    <TabsList aria-label="Insight groups">
      {insightViews.map((value) => (
        <TabsTrigger key={value} value={value} className="mb-0 px-1 text-sm sm:px-3 sm:text-base">
          {viewLabels[value]}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}

function InsightCard({
  insight,
  source,
  scheduledFor,
}: {
  insight: CustomerInsightResponse;
  source: Source;
  scheduledFor?: string;
}) {
  const hide = useHideInsight(source);
  const { data: session } = useSessionContext();
  return (
    <Card className="space-y-3 p-4 sm:p-5">
      <h2 className="text-md font-semibold">{insightTitles[insight.kind]}</h2>
      {insight.factText ? (
        <p>
          <span className="mr-1.5 text-xs font-semibold text-text-muted">FACT</span>
          {insight.factText}
        </p>
      ) : null}
      {insight.tipText ? (
        <p>
          <span className="mr-1.5 text-xs font-semibold text-ai-text">AI TIP</span>
          {insight.tipText}
        </p>
      ) : null}
      <InsightFiguresList figures={insight.figures} />
      {insight.kind === 'loyalty_steps' && session?.currentStore?.canEditAutomations && (
        <Link
          href="/automations/new?template=first_order_follow_up"
          className="inline-block text-sm font-medium text-action hover:underline"
        >
          Set up first-order follow-up
        </Link>
      )}
      <InsightProductAction kind={insight.kind} />
      {scheduledFor && <ScheduleCampaign scheduledFor={scheduledFor} />}
      <InsightCampaignAction insight={insight} />
      <InsightMethodDetails kind={insight.kind} sourceLabel={sourceLabels[source]} />
      {hide.error ? (
        <p role="alert" className="text-sm text-danger">
          {hide.error.message}
        </p>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-text-muted">Updated {formatDateSmart(insight.builtAt)}</span>
        <Button
          variant="secondary"
          size="sm"
          loading={hide.isPending}
          onClick={() => hide.mutate(insight.id)}
        >
          Not useful
        </Button>
      </div>
    </Card>
  );
}

function InsightProductAction({ kind }: Pick<CustomerInsightResponse, 'kind'>) {
  const { data: session } = useSessionContext();
  const store = session?.currentStore;
  if (kind !== 'first_product_regulars' || !store?.canViewProducts || !store.canEditSocial)
    return null;
  return (
    <Link
      href="/social/posts/new?source=first-product-insight"
      className="inline-block text-sm font-medium text-action hover:underline"
    >
      Draft a product post
    </Link>
  );
}

function ScheduleCampaign({ scheduledFor }: { scheduledFor: string }) {
  const { data } = useSessionContext();
  if (!data?.currentStore?.canEditCampaigns) return null;
  return (
    <div className="space-y-1">
      <p className="text-sm text-text-muted">
        Next suggested time <time dateTime={scheduledFor}>{formatDateTime(scheduledFor)}</time>
      </p>
      <Link
        href={`/campaigns/new?schedule=${encodeURIComponent(scheduledFor)}`}
        className="text-sm font-medium text-action hover:underline"
      >
        Use this time for a campaign
      </Link>
    </div>
  );
}

function InsightsSkeleton() {
  return (
    <div role="status" className="grid gap-4 lg:grid-cols-2">
      <p className="sr-only">Loading insights</p>
      {Array.from({ length: 4 }, (_, index) => (
        <Skeleton key={index} className="h-56 w-full" />
      ))}
    </div>
  );
}
