import type { CampaignResultsResponse } from '@dakly/contracts/campaigns';
import { formatCount } from '@dakly/contracts/money';

import { smsAvailable } from '@/lib/messaging-channels';

// Codes the sender writes; anything else shows as its own text so nothing is hidden.
const failureLabels: Record<string, string> = {
  provider_confirmed_not_sent: 'The provider did not send it',
  outcome_unknown: 'The provider did not confirm the result',
  send_attempts_exhausted: 'Still failing after several tries',
  recipient_unreachable: 'The customer could not be reached on WhatsApp',
  meta_user_limit: 'Meta limits marketing messages to this customer for now',
  recipient_opted_out: 'The customer stopped marketing messages on WhatsApp',
  window_closed: 'The customer’s message window was closed',
  unknown: 'No reason given',
};

// Meta's own error number, for a failure that has no plain words yet.
function failureLabel(code: string) {
  const meta = /^whatsapp_(\d+)$/.exec(code);
  return (
    failureLabels[code] ?? (meta ? `WhatsApp could not deliver it (Meta code ${meta[1]})` : code)
  );
}

export function CampaignFailures({ results }: { results: CampaignResultsResponse }) {
  if (results.failureReasons.length === 0) return null;
  return (
    <section aria-labelledby="failures-heading" className="max-w-xl space-y-3">
      <h2 id="failures-heading" className="text-lg font-semibold">
        Failures
      </h2>
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
        {results.failureReasons.map(({ code, count }) => (
          <li key={code} className="flex items-center justify-between gap-3 p-3">
            <span className="break-words">{failureLabel(code)}</span>
            <span className="font-semibold tabular-nums">{formatCount(count)}</span>
          </li>
        ))}
      </ul>
      {smsAvailable && results.smsFallbackCount > 0 ? (
        <p className="text-sm text-text-muted">
          {formatCount(results.smsFallbackCount)} of them agreed to SMS and have a phone number, so
          they can be reached by SMS.
        </p>
      ) : null}
    </section>
  );
}
