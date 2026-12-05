'use client';
import type { ReactNode } from 'react';

import type { ReconciliationLine } from '@dakly/contracts/admin-reconciliation';
import { formatMoney } from '@dakly/contracts/money';
import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';

import { LineForm } from './line-form';
import { ManualMatch } from './manual-match';

export const gatewayNames = { bkash: 'bKash', nagad: 'Nagad', city_bank: 'City Bank' } as const;

const lineLabels = {
  unmatched: 'Unmatched',
  escalated: 'Escalated',
  matched: 'Matched',
  gateway_error: 'Gateway error',
  refunded: 'Refunded',
} satisfies Record<ReconciliationLine['status'], string>;

export function LineCard({
  line,
  canEdit,
  children,
}: {
  line: ReconciliationLine;
  canEdit?: boolean;
  children?: ReactNode;
}) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{gatewayNames[line.gateway]}</h3>
        <Badge>{lineLabels[line.status]}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-1">
        <dt className="text-text-muted">Transaction</dt>
        <dd className="break-all">{line.gatewayTransactionId}</dd>
        <dt className="text-text-muted">Amount</dt>
        <dd>{formatMoney(line.amountPoisha)}</dd>
        <dt className="text-text-muted">Fee</dt>
        <dd>{formatMoney(line.feePoisha)}</dd>
        <dt className="text-text-muted">Report date</dt>
        <dd>{line.settlementDate}</dd>
      </dl>
      {line.note ? <p className="text-text-muted">Note: {line.note}</p> : null}
      {canEdit ? (
        <>
          <ManualMatch lineId={line.id} />
          <LineForm lineId={line.id} />
        </>
      ) : null}
      {children}
    </Card>
  );
}
