import type { AnalyticsAiVersionRow, AnalyticsView } from '@dakly/contracts/analytics';
import { formatCount, formatMoney } from '@dakly/contracts/money';
import { Card } from '@dakly/ui/card';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useAnalyticsAiVersions } from '../api/analytics-overview';

export function AnalyticsAiVersions({ period }: { period: AnalyticsView['period'] }) {
  return (
    <section aria-labelledby="ai-version-report-heading" className="space-y-3">
      <h2 id="ai-version-report-heading" className="text-lg font-semibold">
        Outcomes by prompt version
      </h2>
      <PromptVersionResults period={period} />
    </section>
  );
}

function PromptVersionResults({ period }: { period: AnalyticsView['period'] }) {
  const report = useAnalyticsAiVersions(period);
  if (report.isPending)
    return (
      <Skeleton role="status" aria-label="Loading prompt version report" className="h-40 w-full" />
    );
  if (report.error)
    return (
      <QueryError
        message={report.error.message}
        onRetry={() => report.refetch()}
        retryLabel="Retry prompt version report"
      />
    );
  if (!report.data.versions.length)
    return (
      <Card className="p-4 text-text-muted">
        No prompt versions recorded for the selected period.
      </Card>
    );
  return (
    <ul className="space-y-3" aria-busy={report.isPlaceholderData}>
      {report.data.versions.map((version) => (
        <li key={JSON.stringify([version.promptVersion, version.model])}>
          <PromptVersionCard version={version} />
        </li>
      ))}
    </ul>
  );
}

function countWithRate(count: number, rate: number | null) {
  return rate === null ? formatCount(count) : `${formatCount(count)} (${rate}%)`;
}

function PromptVersionCard({ version }: { version: AnalyticsAiVersionRow }) {
  const metrics = [
    ['Chats', formatCount(version.chats)],
    ['Replies', formatCount(version.replies)],
    ['Orders won', countWithRate(version.ordersWon, version.ordersWonPercent)],
    ['Handed over', countWithRate(version.handedOver, version.handoverPercent)],
    ['Thumbs-down replies', countWithRate(version.thumbsDownReplies, version.thumbsDownPercent)],
    [
      'Average model reply time',
      version.averageReplyMs === null ? '—' : `${formatCount(version.averageReplyMs)} ms`,
    ],
    ['Average tool rounds', version.averageToolRounds ?? '—'],
    ['Cost per chat', formatMoney(BigInt(version.costPerChatPoisha))],
  ];
  return (
    <Card className="space-y-3 p-4">
      <div className="space-y-0.5">
        <h3 className="font-semibold break-all">{version.promptVersion}</h3>
        <p className="text-sm break-all text-text-muted">{version.model}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-4">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-text-muted">{label}</dt>
            <dd className="mt-0.5 font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
