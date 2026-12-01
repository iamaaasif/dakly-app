import type { AutomationStep } from '@dakly/contracts/automations/graph';
import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import { useWhatsAppTemplates } from '../../whatsapp-templates/api/whatsapp-templates';
import { Field } from './workflow-panel-field';

type SendStep = Extract<AutomationStep, { kind: 'send' }>;
const NO_TEMPLATE = 'none';

function variableCount(body: string) {
  return Math.max(0, ...[...body.matchAll(/\{\{(\d+)\}\}/g)].map(([, number]) => Number(number)));
}

// The server checks the same rules again; this only keeps the list to templates a step can use.
function isUsable(template: WhatsAppTemplate, step: SendStep) {
  return (
    template.status === 'approved' &&
    template.category !== 'authentication' &&
    (template.category === 'utility' || step.category === 'marketing') &&
    !template.hasMediaHeader &&
    !template.headerText?.includes('{{') &&
    !template.buttons.some((button) => button.type === 'url' && button.url.includes('{{'))
  );
}

function TemplateSelect({
  value,
  templates,
  onChoose,
}: {
  value: string | undefined;
  templates: WhatsAppTemplate[];
  onChoose: (id: string) => void;
}) {
  return (
    <Field
      label="WhatsApp template"
      hint="Without a template, WhatsApp sends the message only within 24 hours of the customer's last message. An approved template can go out at any time."
    >
      <Select value={value ?? NO_TEMPLATE} onValueChange={onChoose}>
        <SelectTrigger aria-label="WhatsApp template">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_TEMPLATE}>No template</SelectItem>
          {templates.map((template) => (
            <SelectItem key={template.id} value={template.id}>
              {template.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

function VariableFields({
  template,
  values,
  onFill,
}: {
  template: WhatsAppTemplate;
  values: string[];
  onFill: (index: number, value: string) => void;
}) {
  return Array.from({ length: variableCount(template.body) }, (_, index) => {
    const value = values[index] ?? '';
    const example = template.bodyExamples[index];
    return (
      <Field
        key={index}
        label={`Variable ${index + 1}`}
        hint={example && `For example ${example}`}
        error={value.trim() ? undefined : `Fill in variable ${index + 1}.`}
      >
        <Input
          aria-label={`Variable ${index + 1}`}
          value={value}
          maxLength={200}
          aria-invalid={!value.trim()}
          onChange={(event) => onFill(index, event.target.value)}
        />
      </Field>
    );
  });
}

export function WhatsAppTemplateFields({
  step,
  onChange,
}: {
  step: SendStep;
  onChange: (step: SendStep) => void;
}) {
  const templates = useWhatsAppTemplates();
  const chosen = step.message.whatsappTemplate;
  const usable = (templates.data?.items ?? []).filter((template) => isUsable(template, step));
  const selected = usable.find(({ id }) => id === chosen?.templateId);

  function choose(id: string) {
    const next = usable.find((template) => template.id === id);
    onChange({
      ...step,
      message: {
        text: step.message.text,
        messengerText: step.message.messengerText,
        buttons: step.message.buttons,
        whatsappTemplate: next && {
          templateId: next.id,
          variables: Array.from({ length: variableCount(next.body) }, () => ''),
        },
      },
    });
  }

  const fill = (index: number, value: string) =>
    chosen &&
    onChange({
      ...step,
      message: {
        ...step.message,
        whatsappTemplate: {
          ...chosen,
          variables: chosen.variables.map((current, at) => (at === index ? value : current)),
        },
      },
    });

  return (
    <div className="space-y-4">
      <TemplateSelect value={chosen?.templateId} templates={usable} onChoose={choose} />
      {selected && (
        <p className="rounded-md bg-surface-muted p-3 text-sm whitespace-pre-wrap">
          {selected.body}
        </p>
      )}
      {chosen && selected && (
        <VariableFields template={selected} values={chosen.variables} onFill={fill} />
      )}
    </div>
  );
}
