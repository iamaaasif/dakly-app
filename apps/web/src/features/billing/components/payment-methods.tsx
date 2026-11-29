import type { PlanOverview } from '@dakly/contracts/billing';
import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';

export function PaymentMethods({
  renewalMethod,
}: {
  renewalMethod: PlanOverview['renewalMethod'];
}) {
  const autoPay = renewalMethod === 'bkash_agreement';
  return (
    <Card className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">Payment methods</h2>
        <p className="text-sm text-text-muted">
          bKash pays automatically each billing period. With Nagad we text you a payment link 3 days
          before each bill.
        </p>
      </div>
      <ul className="space-y-3">
        <Method
          name="bKash"
          note={autoPay ? 'Auto-pay · charged on your billing date' : 'Pay with a link we text you'}
          badge={autoPay ? <Badge variant="warning">Default</Badge> : null}
        />
        <Method name="Nagad" note="One-time payment link" badge={null} />
        <Method
          name="Card (City Bank)"
          note="Card payments are not available yet"
          badge={<Badge>Coming soon</Badge>}
        />
      </ul>
    </Card>
  );
}

function Method({ name, note, badge }: { name: string; note: string; badge: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border border-border p-4">
      <div>
        <p className="flex items-center gap-2 font-semibold">
          {name}
          {badge}
        </p>
        <p className="text-sm text-text-muted">{note}</p>
      </div>
    </li>
  );
}
