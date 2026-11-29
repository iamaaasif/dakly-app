import type { AutomationStepStats } from '@dakly/contracts/automations';
import type { AutomationGraph } from '@dakly/contracts/automations/graph';
import { formatCount, formatMoney } from '@dakly/contracts/money';

// Below this many people a path, a difference between paths is more likely luck than a result.
export const MIN_PEOPLE_PER_PATH = 100;

type Splits = AutomationStepStats['splits'];
type PathResults = Splits[string][number];

function percentOf(step: AutomationGraph['steps'][string] | undefined, path: number) {
  return step?.kind === 'random_split' ? step.paths[path - 1]?.percent : undefined;
}

function PathRow({ path, percent }: { path: PathResults; percent: number | undefined }) {
  return (
    <tr>
      <td className="pr-4">
        {`Path ${path.path}`}
        {percent !== undefined && ` (${percent}%)`}
      </td>
      <td className="pr-4 text-right">{formatCount(path.people)}</td>
      <td className="pr-4 text-right">{formatCount(path.sent)}</td>
      <td className="pr-4 text-right">{formatCount(path.delivered)}</td>
      <td className="pr-4 text-right">{formatCount(path.read)}</td>
      <td className="pr-4 text-right">{formatCount(path.tapped)}</td>
      <td className="pr-4 text-right">{formatCount(path.orders)}</td>
      <td className="text-right">{formatMoney(BigInt(path.revenuePoisha))}</td>
    </tr>
  );
}

export function WorkflowSplitResults({
  graph,
  splits,
}: {
  graph: AutomationGraph;
  splits: Splits;
}) {
  const keys = Object.keys(splits).filter((key) => graph.steps[key]?.kind === 'random_split');
  if (keys.length === 0) return null;
  return (
    <section
      aria-label="A/B results"
      className="absolute bottom-3 left-3 z-10 max-h-[40%] max-w-[calc(100%-1.5rem)] space-y-3 overflow-auto rounded-lg border border-border bg-surface p-3 shadow-card"
    >
      {keys.map((key) => {
        const step = graph.steps[key];
        const paths = splits[key] ?? [];
        const early = paths.some((path) => path.people < MIN_PEOPLE_PER_PATH);
        return (
          <div key={key}>
            <h2 className="text-sm font-semibold">Random split results</h2>
            <table className="mt-1 text-sm tabular-nums">
              <thead className="text-left text-text-muted">
                <tr>
                  <th className="pr-4 font-normal">Path</th>
                  <th className="pr-4 text-right font-normal">People</th>
                  <th className="pr-4 text-right font-normal">Sent</th>
                  <th className="pr-4 text-right font-normal">Delivered</th>
                  <th className="pr-4 text-right font-normal">Read</th>
                  <th className="pr-4 text-right font-normal">Tapped</th>
                  <th className="pr-4 text-right font-normal">Orders</th>
                  <th className="text-right font-normal">Revenue</th>
                </tr>
              </thead>
              <tbody>
                {paths.map((path) => (
                  <PathRow key={path.path} path={path} percent={percentOf(step, path.path)} />
                ))}
              </tbody>
            </table>
            {early && (
              <p className="mt-1 text-xs text-text-muted">
                Too early to tell. Each path needs {MIN_PEOPLE_PER_PATH} people.
              </p>
            )}
          </div>
        );
      })}
    </section>
  );
}
