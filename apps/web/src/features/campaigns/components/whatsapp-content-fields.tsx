'use client';

import { useEffect } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import { bodyVariableCount } from '@dakly/contracts/whatsapp-templates';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

import { useCampaignTemplates } from '../api/campaign-templates';
import { selectClass } from './use-messenger-draft-form';
import type { WhatsAppDraftInput } from './use-whatsapp-draft-form';

export function useSelectedTemplate() {
  const { control } = useFormContext<WhatsAppDraftInput>();
  const id = useWatch({ control, name: 'whatsappTemplateId' });
  const templates = useCampaignTemplates();
  return templates.data?.items.find((template) => template.id === id);
}

// A draft holds the parts filled so far; the rest start empty, the first as the customer's name.
function useVariableSlots(count: number) {
  const { getValues, setValue } = useFormContext<WhatsAppDraftInput>();
  useEffect(() => {
    const filled = getValues('variables');
    if (filled.length >= count) return;
    const missing = Array.from({ length: count - filled.length }, (_, offset) => ({
      kind: filled.length + offset === 0 ? ('first_name' as const) : ('text' as const),
      value: '',
    }));
    setValue('variables', [...filled, ...missing]);
  }, [count, getValues, setValue]);
}

export function WhatsAppContentFields() {
  const template = useSelectedTemplate();
  const found = template ? bodyVariableCount(template.body) : 0;
  const count = found === 'invalid' ? 0 : found;
  useVariableSlots(count);
  const { control } = useFormContext<WhatsAppDraftInput>();
  // The inputs wait for their slots, or the browser's first option would fill them in.
  const slots = useWatch({ control, name: 'variables' }).length;
  if (!template)
    return <p className="text-text-muted">Choose a template in the first step to fill it in.</p>;
  const hasImage = template.headerFormat === 'image';
  if (count === 0 && !hasImage)
    return <p className="text-text-muted">This template has nothing to fill in.</p>;
  if (slots < count) return null;
  return (
    <div className="space-y-4">
      {hasImage && <HeaderImageField />}
      {count > 0 && (
        <p className="text-text-muted">
          Fill in each part of the template. Every customer gets the same text, or their own first
          name.
        </p>
      )}
      {Array.from({ length: count }, (_, index) => (
        <VariableFields key={index} index={index} />
      ))}
    </div>
  );
}

function VariableFields({ index }: { index: number }) {
  const { register, control } = useFormContext<WhatsAppDraftInput>();
  const kind = useWatch({ control, name: 'variables' })[index]?.kind;
  return (
    <div className="grid gap-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
      <FormField name={`variables.${index}.kind`} label={`Part ${index + 1}`}>
        {(field) => (
          <select {...field} {...register(`variables.${index}.kind`)} className={selectClass}>
            <option value="first_name">First name</option>
            <option value="text">Same for all</option>
          </select>
        )}
      </FormField>
      <FormField
        name={`variables.${index}.value`}
        label={kind === 'first_name' ? 'If we have no name, say' : 'Text'}
      >
        {(field) => <Input {...field} {...register(`variables.${index}.value`)} />}
      </FormField>
    </div>
  );
}

function HeaderImageField() {
  const { register } = useFormContext<WhatsAppDraftInput>();
  return (
    <FormField
      name="imageUrl"
      label="Header image link"
      hint="This template has a picture at the top. Use a picture your shop hosts at an https link."
    >
      {(field) => (
        <Input
          {...field}
          {...register('imageUrl', { setValueAs: (value: string) => value.trim() })}
          inputMode="url"
        />
      )}
    </FormField>
  );
}
