import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm, useFormContext } from 'react-hook-form';
import { z } from 'zod';

import {
  websiteChannelSettingsSchema,
  websiteWidgetDefaults,
  websiteWidgetSettingsSchema,
  type WebsiteChannel,
  type WebsiteChannelSettings,
} from '@dakly/contracts/website-channel';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { Textarea } from '@dakly/ui/textarea';

import { WebsiteChatPreview } from './website-chat-preview';
import { SessionDialog as Dialog } from '@/components/session-dialog';
import { formError } from '@/lib/form-error';

// Domains are typed one a line; the contracts schema checks the list when the form is sent.
const form = websiteWidgetSettingsSchema.extend({
  domains: z.string().trim().min(1, 'Add a domain'),
});
type Form = z.infer<typeof form>;

const toSettings = (values: Form) =>
  websiteChannelSettingsSchema.safeParse({
    allowedDomains: values.domains.split(/[\s,]+/).filter(Boolean),
    widget: {
      color: values.color,
      greeting: values.greeting,
      hoursMessage: values.hoursMessage,
      position: values.position,
    },
  });

type WebsiteChatDialogProps = {
  current: WebsiteChannel | null;
  onSave: (settings: WebsiteChannelSettings) => Promise<unknown>;
  onClose: () => void;
};

export function WebsiteChatDialog({ current, onSave, onClose }: WebsiteChatDialogProps) {
  const methods = useForm<Form>({
    resolver: zodResolver(form),
    defaultValues: {
      ...(current?.widget ?? websiteWidgetDefaults),
      domains: current?.allowedDomains.join('\n') ?? '',
    },
  });
  const [color, greeting, hoursMessage, position] = methods.watch([
    'color',
    'greeting',
    'hoursMessage',
    'position',
  ]);
  const submit = async (values: Form) => {
    const parsed = toSettings(values);
    if (!parsed.success) {
      methods.setError('domains', { message: parsed.error.issues[0]?.message });
      return;
    }
    try {
      await onSave(parsed.data);
      onClose();
    } catch (error) {
      formError(error, methods.setError);
    }
  };
  return (
    <Dialog open title="Chat on your website" onClose={onClose}>
      <FormProvider {...methods}>
        <form
          className="space-y-4"
          noValidate
          onSubmit={methods.handleSubmit((values) => submit(values))}
        >
          <WebsiteChatFields />
          <WebsiteChatPreview
            color={color}
            greeting={greeting}
            hoursMessage={hoursMessage}
            position={position}
          />
          {methods.formState.errors.root ? (
            <p role="alert" className="text-sm text-danger">
              {methods.formState.errors.root.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-3 border-t border-border pt-4">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={methods.formState.isSubmitting}>
              Save
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}

function WebsiteChatFields() {
  const { register } = useFormContext<Form>();
  return (
    <>
      <FormField
        name="domains"
        label="Websites"
        hint="One host name a line, such as shop.com or *.shop.com. The chat works only on these."
      >
        {(control) => <Textarea {...control} {...register('domains')} rows={3} />}
      </FormField>
      <FormField name="greeting" label="First message">
        {(control) => <Input {...control} {...register('greeting')} />}
      </FormField>
      <FormField
        name="hoursMessage"
        label="Message when nobody is here"
        optional
        hint="Shown under the first message. The AI still answers."
      >
        {(control) => <Input {...control} {...register('hoursMessage')} />}
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField name="color" label="Colour">
          {(control) => <Input {...control} {...register('color')} type="color" />}
        </FormField>
        <FormField name="position" label="Side of the page">
          {(control) => (
            <select
              {...control}
              {...register('position')}
              className="min-h-11 w-full rounded-md border border-input-border bg-surface px-3"
            >
              <option value="right">Right</option>
              <option value="left">Left</option>
            </select>
          )}
        </FormField>
      </div>
    </>
  );
}
