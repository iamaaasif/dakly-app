'use client';

import { useState } from 'react';

import type { CustomerInsightResponse } from '@dakly/contracts/customer-insights';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';

import { insightTitles } from './insight-figures';

const methods: Record<CustomerInsightResponse['kind'], string> = {
  first_product_regulars:
    'Dakly uses the category of the highest-value line in each buyer’s first order. It looks at first orders placed 90 to 180 days before the report period and counts who bought again within 90 days. Categories with fewer than five buyers are left out.',
  due_to_reorder:
    'Dakly adds each buyer’s median gap between orders to their last order date. It counts expected reorders for the next four weeks and shows buyers within five days of their expected date.',
  best_time:
    'Dakly groups orders from the selected period by weekday and hour in the shop’s time zone. It shows the two busiest hours between 5 pm and 11 pm.',
  loyalty_steps:
    'Dakly finds customers who bought during the selected period. It counts how many had placed at least two, three or five orders by the end of that period.',
  places:
    'Dakly ranks districts by order count using the delivery address. The repeat rate is the share of known buyers in the district who have placed at least two orders.',
};

export function InsightMethodDetails({
  kind,
  sourceLabel,
}: {
  kind: CustomerInsightResponse['kind'];
  sourceLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const title = insightTitles[kind];

  return (
    <div>
      <Button
        variant="secondary"
        size="sm"
        aria-label={`See details for ${title}`}
        onClick={() => setOpen(true)}
      >
        See details
      </Button>
      {open && (
        <Dialog title="How Dakly knows" subtitle={title} open onClose={() => setOpen(false)}>
          <p className="text-sm">{methods[kind]}</p>
          <dl className="mt-4 flex gap-2 text-sm">
            <dt className="text-text-muted">Order source</dt>
            <dd className="font-medium">{sourceLabel}</dd>
          </dl>
        </Dialog>
      )}
    </div>
  );
}
