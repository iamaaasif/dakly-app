import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';
import { Badge } from '@dakly/ui/badge';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';

import { categoryLabels, fillExamples, languageLabel, statusLabels } from './template-labels';

const ratings = { green: 'High', yellow: 'Medium', red: 'Low' } as const;

export function TemplateCard({
  template,
  onFix,
}: {
  template: WhatsAppTemplate;
  onFix: (() => void) | undefined;
}) {
  const status = statusLabels[template.status];
  const rating = template.qualityRating === 'unknown' ? null : ratings[template.qualityRating];
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold wrap-anywhere">{template.name}</h2>
        <Badge variant={status.variant}>{status.label}</Badge>
        <Badge>{categoryLabels[template.category]}</Badge>
        <Badge>{languageLabel(template.language)}</Badge>
        {rating ? <Badge>Quality: {rating}</Badge> : null}
      </div>
      <p className="rounded-md bg-surface-muted p-3 text-sm whitespace-pre-line">
        {fillExamples(template.body, template.bodyExamples)}
      </p>
      {template.rejectionReason ? (
        <div role="note" className="rounded-md bg-danger-soft p-3 text-sm text-danger">
          <p className="font-semibold">Why Meta said no</p>
          <p>{template.rejectionReason}</p>
        </div>
      ) : null}
      {onFix && canEdit(template) ? (
        <Button variant="secondary" onClick={onFix}>
          {template.status === 'rejected' ? 'Fix and send again' : 'Edit'}
        </Button>
      ) : null}
    </Card>
  );
}

// A header made in Meta's tools would be dropped by an edit, so those stay in Meta.
function canEdit(template: WhatsAppTemplate) {
  return (
    ['rejected', 'approved', 'paused'].includes(template.status) &&
    !template.hasMediaHeader &&
    !template.headerText
  );
}
