import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm, useFormContext, type UseFormSetError } from 'react-hook-form';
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

type PageGreeting = WebsiteChannelSettings['widget']['pageGreetings'][number];

// Domains and page greetings are typed one a line; the contracts schema checks the lists when the
// form is sent.
const form = websiteWidgetSettingsSchema.omit({ pageGreetings: true }).extend({
  domains: z.string().trim().min(1, 'Add a domain'),
  pageGreetings: z.string(),
});
type Form = z.infer<typeof form>;

// A line is the page, a space, then the message: "/shoes Looking for shoes?".
const pageGreetingLines = (lines: PageGreeting[]) =>
  lines.map((line) => `${line.path} ${line.greeting}`).join('\n');

function parsePageGreetings(text: string): PageGreeting[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [path = '', ...words] = line.split(/\s+/);
      return { path, greeting: words.join(' ') };
    });
}

const toSettings = (values: Form) =>
  websiteChannelSettingsSchema.safeParse({
    allowedDomains: values.domains.split(/[\s,]+/).filter(Boolean),
    widget: {
      color: values.color,
      greeting: values.greeting,
      hoursMessage: values.hoursMessage,
      pageGreetings: parsePageGreetings(values.pageGreetings),
      position: values.position,
    },
  });

const defaultValuesFor = (current: WebsiteChannel | null): Form => ({
  ...(current?.widget ?? websiteWidgetDefaults),
  pageGreetings: pageGreetingLines(current?.widget.pageGreetings ?? []),
  domains: current?.allowedDomains.join('\n') ?? '',
});

function reportInvalid(setError: UseFormSetError<Form>, error: z.ZodError) {
  const issue = error.issues[0];
  const field = issue?.path.includes('pageGreetings') ? 'pageGreetings' : 'domains';
  setError(field, { message: issue?.message });
}

type WebsiteChatDialogProps = {
  current: WebsiteChannel | null;
  onSave: (settings: WebsiteChannelSettings) => Promise<unknown>;
  onClose: () => void;
};

export function WebsiteChatDialog({ current, onSave, onClose }: WebsiteChatDialogProps) {
  const methods = useForm<Form>({
    resolver: zodResolver(form),
    defaultValues: defaultValuesFor(current),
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
      reportInvalid(methods.setError, parsed.error);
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
        name="pageGreetings"
        label="First message by page"
        optional
        hint="One a line: the page, a space, then the message, such as /shoes Looking for shoes? End a page with /* to cover every page below it, such as /shop/*. Other pages show the first message above."
      >
        {(control) => <Textarea {...control} {...register('pageGreetings')} rows={3} />}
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
