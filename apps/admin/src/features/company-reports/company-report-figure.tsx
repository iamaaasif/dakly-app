import { Card } from '@dakly/ui/card';

export function CompanyReportFigure({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail?: string;
}) {
  return (
    <Card className="space-y-1 p-4">
      <dt className="text-muted text-sm">{label}</dt>
      <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
      {detail && <dd className="text-muted text-sm">{detail}</dd>}
    </Card>
  );
}
