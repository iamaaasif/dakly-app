import { Card } from '@dakly/ui/card';

import { billingGatewayChoices } from '../billing-data';

export function PaymentMethods() {
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Payment methods</h2>
      <ul className="space-y-3">
        {billingGatewayChoices
          .filter(({ available }) => available)
          .map(({ name }) => (
            <li key={name} className="rounded-lg border border-border p-4">
              <p className="font-semibold">{name}</p>
              <p className="text-sm text-text-muted">One-time payment link</p>
            </li>
          ))}
      </ul>
    </Card>
  );
}
