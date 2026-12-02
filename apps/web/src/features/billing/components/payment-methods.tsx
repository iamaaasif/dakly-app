import { Badge } from '@dakly/ui/badge';
import { Card } from '@dakly/ui/card';

export function PaymentMethods() {
  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-semibold">Payment methods</h2>
      <ul className="space-y-3">
        <Method name="Nagad" note="One-time payment link" badge={null} />
        <Method name="bKash" badge={<Badge>Coming soon</Badge>} />
        <Method name="Bangla QR" badge={<Badge>Coming soon</Badge>} />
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
