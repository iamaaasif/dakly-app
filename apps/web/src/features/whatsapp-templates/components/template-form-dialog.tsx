import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Controller,
  FormProvider,
  useFieldArray,
  useForm,
  useWatch,
  type Control,
} from 'react-hook-form';

import {
  bodyVariableCount,
  submitWhatsAppTemplateSchema,
  type SubmitWhatsAppTemplateInput,
  type WhatsAppTemplate,
} from '@dakly/contracts/whatsapp-templates';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { Textarea } from '@dakly/ui/textarea';

import {
  useFixWhatsAppTemplate,
  useSubmitWhatsAppTemplate,
  useUploadTemplateHeaderImage,
} from '../api/whatsapp-templates';
import { HeaderImageField } from './template-header-image-field';
import { fillExamples } from './template-labels';
import { SessionDialog as Dialog } from '@/components/session-dialog';
import { formError } from '@/lib/form-error';

type Props = { template: WhatsAppTemplate | null; onClose: () => void };

function defaults(template: WhatsAppTemplate | null): SubmitWhatsAppTemplateInput {
  if (!template)
    return {
      name: '',
      language: 'bn',
      category: 'marketing',
      body: '',
      bodyExamples: [],
      footer: null,
      buttons: [],
    };
  return {
    name: template.name,
    language: template.language === 'bn' ? 'bn' : 'en',
    category: template.category === 'utility' ? 'utility' : 'marketing',
    body: template.body,
    bodyExamples: template.bodyExamples,
    footer: template.footer,
    buttons: template.buttons,
  };
}

// A new template uploads its header picture first, then names it in the submit.
function useSaveTemplate(template: WhatsAppTemplate | null, headerFile: File | null) {
  const submit = useSubmitWhatsAppTemplate();
  const fix = useFixWhatsAppTemplate(template?.id ?? '');
  const upload = useUploadTemplateHeaderImage();
  return {
    pending: submit.isPending || fix.isPending || upload.isPending,
    async save(input: SubmitWhatsAppTemplateInput) {
      if (template) {
        const { category, body, bodyExamples, footer, buttons } = input;
        await fix.mutateAsync({ category, body, bodyExamples, footer, buttons });
        return;
      }
      const headerImage = headerFile ? await upload.mutateAsync(headerFile) : undefined;
      await submit.mutateAsync({ ...input, headerImage });
    },
  };
}

export function TemplateFormDialog({ template, onClose }: Props) {
  const form = useForm<SubmitWhatsAppTemplateInput>({
    resolver: zodResolver(submitWhatsAppTemplateSchema),
    defaultValues: defaults(template),
  });
  const [headerFile, setHeaderFile] = useState<File | null>(null);
  const { save, pending } = useSaveTemplate(template, headerFile);
  return (
    <Dialog
      open
      title={template ? 'Fix template' : 'New WhatsApp template'}
      subtitle="Meta reviews every template before you can send it."
      onClose={onClose}
    >
      <FormProvider {...form}>
        <form
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit(async (input) => {
            try {
              await save(input);
              onClose();
            } catch (error) {
              formError(error, form.setError);
            }
          })}
        >
          {template?.status === 'approved' ? (
            <p role="note" className="rounded-md bg-warning-soft p-3 text-sm text-warning">
              Campaigns using this template wait until Meta approves the change.
            </p>
          ) : null}
          <IdentityFields locked={Boolean(template)} />
          {template ? null : <HeaderImageField file={headerFile} onChange={setHeaderFile} />}
          <BodyField />
          <ExampleFields control={form.control} />
          <FooterField />
          <ButtonFields control={form.control} />
          <Preview control={form.control} headerFile={headerFile} />
          {form.formState.errors.root ? (
            <p role="alert" className="text-sm text-danger">
              {form.formState.errors.root.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-3 border-t border-border pt-4">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Send to Meta for review
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}

function IdentityFields({ locked }: { locked: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <FormField
        name="name"
        label="Template name"
        hint="Lowercase letters, digits and underscores, like eid_offer."
      >
        {(control) => <NameInput control={control} locked={locked} />}
      </FormField>
      <FormField name="category" label="Type of message">
        {(control) => (
          <OptionSelect
            name="category"
            control={control}
            options={[
              ['marketing', 'Marketing: offers and news'],
              ['utility', 'Utility: order and delivery updates'],
            ]}
          />
        )}
      </FormField>
      <FormField name="language" label="Language">
        {(control) => (
          <OptionSelect
            name="language"
            control={control}
            locked={locked}
            options={[
              ['bn', 'Bangla'],
              ['en', 'English'],
            ]}
          />
        )}
      </FormField>
    </div>
  );
}

type FieldControl = { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined };

function NameInput({ control, locked }: { control: FieldControl; locked: boolean }) {
  return (
    <Controller<SubmitWhatsAppTemplateInput, 'name'>
      name="name"
      render={({ field }) => <Input {...control} {...field} disabled={locked} />}
    />
  );
}

function OptionSelect({
  name,
  control,
  options,
  locked = false,
}: {
  name: 'category' | 'language';
  control: FieldControl;
  options: [string, string][];
  locked?: boolean;
}) {
  return (
    <Controller<SubmitWhatsAppTemplateInput, typeof name>
      name={name}
      render={({ field }) => (
        <Select value={field.value} onValueChange={field.onChange} disabled={locked}>
          <SelectTrigger {...control}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    />
  );
}

function BodyField() {
  return (
    <FormField
      name="body"
      label="Message"
      hint="Use {{1}}, {{2}} for the customer name or order number. Do not start or end with one."
    >
      {(control) => (
        <Controller<SubmitWhatsAppTemplateInput, 'body'>
          name="body"
          render={({ field }) => (
            <Textarea
              {...control}
              {...field}
              maxLength={1024}
              placeholder="ঈদ মোবারক {{1}}! আজ সব পণ্যে ১০% ছাড়।"
            />
          )}
        />
      )}
    </FormField>
  );
}

// One example for each variable, because Meta wants a sample to review.
function ExampleFields({ control }: { control: Control<SubmitWhatsAppTemplateInput> }) {
  const body = useWatch({ control, name: 'body' });
  const count = bodyVariableCount(body);
  if (count === 'invalid' || count === 0) return null;
  return (
    <div className="space-y-3">
      {Array.from({ length: count }, (_, index) => (
        <FormField
          key={index}
          name={`bodyExamples.${index}`}
          label={`Example for {{${index + 1}}}`}
          hint={index === 0 ? 'A sample value, like রিনা or #1042.' : undefined}
        >
          {(field) => (
            <Controller<SubmitWhatsAppTemplateInput, `bodyExamples.${number}`>
              name={`bodyExamples.${index}`}
              defaultValue=""
              render={({ field: input }) => (
                <Input {...field} {...input} value={input.value ?? ''} />
              )}
            />
          )}
        </FormField>
      ))}
    </div>
  );
}

function FooterField() {
  return (
    <FormField name="footer" label="Footer" optional hint="A short line under the message.">
      {(control) => (
        <Controller<SubmitWhatsAppTemplateInput, 'footer'>
          name="footer"
          render={({ field }) => (
            <Input
              {...control}
              value={field.value ?? ''}
              maxLength={60}
              onChange={(event) => field.onChange(event.target.value || null)}
            />
          )}
        />
      )}
    </FormField>
  );
}

function ButtonFields({ control }: { control: Control<SubmitWhatsAppTemplateInput> }) {
  const { fields, append, remove } = useFieldArray({ control, name: 'buttons' });
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">Buttons (up to 3)</p>
      {fields.map((button, index) => (
        <div key={button.id} className="flex items-start gap-2">
          <div className="grid flex-1 gap-2 md:grid-cols-2">
            <FormField
              name={`buttons.${index}.text`}
              label={button.type === 'url' ? 'Link button text' : 'Reply button text'}
            >
              {(field) => (
                <Controller<SubmitWhatsAppTemplateInput, `buttons.${number}.text`>
                  name={`buttons.${index}.text`}
                  render={({ field: input }) => <Input {...field} {...input} maxLength={25} />}
                />
              )}
            </FormField>
            {button.type === 'url' ? (
              <FormField name={`buttons.${index}.url`} label="Link" hint="No variables in a link.">
                {(field) => (
                  <Controller<SubmitWhatsAppTemplateInput, `buttons.${number}.url`>
                    name={`buttons.${index}.url`}
                    render={({ field: input }) => <Input {...field} {...input} type="url" />}
                  />
                )}
              </FormField>
            ) : null}
          </div>
          <Button
            variant="secondary"
            aria-label={`Remove button ${index + 1}`}
            onClick={() => remove(index)}
          >
            <Trash2 aria-hidden="true" size={16} />
          </Button>
        </div>
      ))}
      {fields.length < 3 ? (
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => append({ type: 'quick_reply', text: '' })}>
            <Plus aria-hidden="true" size={16} /> Reply button
          </Button>
          <Button variant="secondary" onClick={() => append({ type: 'url', text: '', url: '' })}>
            <Plus aria-hidden="true" size={16} /> Link button
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function Preview({
  control,
  headerFile,
}: {
  control: Control<SubmitWhatsAppTemplateInput>;
  headerFile: File | null;
}) {
  const [headerUrl, setHeaderUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!headerFile) return setHeaderUrl(null);
    const url = URL.createObjectURL(headerFile);
    setHeaderUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [headerFile]);
  const [body, examples, footer, buttons] = useWatch({
    control,
    name: ['body', 'bodyExamples', 'footer', 'buttons'],
  });
  return (
    <section aria-label="Preview" className="rounded-md bg-surface-muted p-3">
      <p className="mb-2 text-xs text-text-muted">What your customer sees</p>
      <div className="shadow-sm max-w-xs space-y-2 rounded-md bg-surface p-3 text-sm">
        {headerUrl ? (
          <img
            src={headerUrl}
            alt="Header picture"
            className="max-h-40 w-full rounded-md object-cover"
          />
        ) : null}
        <p className="whitespace-pre-line">{fillExamples(body, examples) || 'Your message'}</p>
        {footer ? <p className="text-xs text-text-muted">{footer}</p> : null}
        {buttons.map((button, index) => (
          <p
            key={index}
            className="rounded-md border border-border py-1.5 text-center font-medium text-action"
          >
            {button.text || 'Button'}
          </p>
        ))}
      </div>
    </section>
  );
}
