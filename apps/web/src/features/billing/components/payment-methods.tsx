import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';

import { billingGatewayChoices } from '../billing-data';

export function PaymentMethods() {
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Payment methods</h2>
      <ul className="space-y-3">
        {billingGatewayChoices.map(({ name, available }) => (
          <Method
            key={name}
            name={name}
            note={available ? 'One-time payment link' : undefined}
            badge={available ? null : <Badge>Coming soon</Badge>}
          />
        ))}
      </ul>
    </Card>
  );
}

function Method({ name, note, badge }: { name: string; note?: string; badge: React.ReactNode }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border border-border p-4">
      <div>
        <p className="flex items-center gap-2 font-semibold">
          {name}
          {badge}
        </p>
        {note && <p className="text-sm text-text-muted">{note}</p>}
      </div>
    </li>
  );
}
