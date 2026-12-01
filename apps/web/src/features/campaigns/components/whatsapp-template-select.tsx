'use client';

import { useFormContext } from 'react-hook-form';

import type { WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';
import { FormField } from '@dakly/ui/form-field';

import type { useCampaignTemplates } from '../api/campaign-templates';
import { selectClass } from './use-messenger-draft-form';
import type { WhatsAppDraftInput } from './use-whatsapp-draft-form';

// A campaign sends only a marketing template Meta approved and has not rated red. A header made
// other than a picture is not sent yet.
function isCampaignTemplate(template: WhatsAppTemplate): boolean {
  return (
    template.status === 'approved' &&
    template.category === 'marketing' &&
    template.qualityRating !== 'red' &&
    (!template.hasMediaHeader || template.headerFormat === 'image')
  );
}

export function WhatsAppTemplateSelect({
  templates,
}: {
  templates: ReturnType<typeof useCampaignTemplates>;
}) {
  const { register, setValue } = useFormContext<WhatsAppDraftInput>();
  if (templates.isPending) return <p role="status">Loading templates…</p>;
  if (templates.isError) return <p role="alert">Your templates could not load. Try again soon.</p>;
  const usable = templates.data.items.filter(isCampaignTemplate);
  const field = register('whatsappTemplateId');
  return (
    <FormField
      name="whatsappTemplateId"
      label="Message template"
      hint={
        usable.length
          ? 'Only approved marketing templates can be sent in a campaign.'
          : 'No approved marketing template yet. Submit one in Templates and come back when Meta approves it.'
      }
    >
      {(control) => (
        <select
          {...control}
          {...field}
          onChange={(event) => {
            void field.onChange(event);
            // The values belong to the old template, so the next step starts them again.
            setValue('variables', [], { shouldDirty: true });
          }}
          className={selectClass}
        >
          <option value="">Choose a template</option>
          {usable.map(({ id, name, language }) => (
            <option key={id} value={id}>
              {name} ({language})
            </option>
          ))}
        </select>
      )}
    </FormField>
  );
}
