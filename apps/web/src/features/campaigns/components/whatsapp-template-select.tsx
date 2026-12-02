'use client';

import { useFormContext } from 'react-hook-form';

import { FormField } from '@dakly/ui/form-field';

import type { useCampaignTemplates } from '../api/campaign-templates';
import { selectClass } from './use-messenger-draft-form';
import type { WhatsAppDraftInput } from './use-whatsapp-draft-form';

export function WhatsAppTemplateSelect({
  templates,
}: {
  templates: ReturnType<typeof useCampaignTemplates>;
}) {
  const { register, setValue } = useFormContext<WhatsAppDraftInput>();
  if (templates.isPending) return <p role="status">Loading templates…</p>;
  if (templates.isError) return <p role="alert">Your templates could not load. Try again soon.</p>;
  const usable = templates.data.items;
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
            setValue('imageUrl', '', { shouldDirty: true });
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
