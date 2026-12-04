import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';
import type { z } from 'zod';

import {
  enableWhatsAppDigestSchema,
  type WhatsAppDigestSettings as DigestSettings,
} from '@dakly/contracts/notifications';
import { ApiError } from '@dakly/ui/api-client';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';

import { useSaveWhatsAppDigestSettings, useWhatsAppDigestSettings } from '../api/whatsapp-digest';

type EnableInput = z.input<typeof enableWhatsAppDigestSchema>;
type EnableOutput = z.output<typeof enableWhatsAppDigestSchema>;

export function WhatsAppDigestSettings() {
  const settings = useWhatsAppDigestSettings();
  return (
    <section
      aria-labelledby="whatsapp-digest-heading"
      className="space-y-3 border-t border-border pt-4"
    >
      <h3 id="whatsapp-digest-heading" className="font-semibold">
        WhatsApp delivery
      </h3>
      {settings.isPending ? <Skeleton className="h-16 w-full" /> : null}
      {settings.error ? (
        <QueryError
          message="Could not load WhatsApp delivery settings."
          onRetry={() => void settings.refetch()}
        />
      ) : null}
      {settings.data ? <WhatsAppDigestControls settings={settings.data} /> : null}
    </section>
  );
}

function WhatsAppDigestControls({ settings }: { settings: DigestSettings }) {
  const save = useSaveWhatsAppDigestSettings();
  const unavailable = unavailableMessage(settings.availability);
  return (
    <div className="space-y-3">
      {settings.maskedPhone ? (
        <p className="text-sm text-text-muted">Verified account number: {settings.maskedPhone}</p>
      ) : null}
      {unavailable ? (
        <p role="status" className="text-sm text-text-muted">
          {unavailable}
        </p>
      ) : null}
      {settings.enabled ? (
        <>
          <p role="status" className="text-sm text-text-muted">
            {settings.availability === 'available'
              ? 'WhatsApp delivery is on. Your saved digest frequency controls when Dakly sends it.'
              : 'Your opt-in is saved. You can turn it off while delivery is unavailable.'}
          </p>
          <Button
            type="button"
            variant="secondary"
            disabled={save.isPending}
            onClick={() => save.mutate({ enabled: false })}
          >
            {save.isPending ? 'Turning off…' : 'Turn off WhatsApp digest'}
          </Button>
          {save.error ? (
            <p role="alert" className="text-sm text-danger">
              {save.error.message}
            </p>
          ) : null}
        </>
      ) : null}
      {!settings.enabled && !unavailable ? <EnableWhatsAppDigestForm /> : null}
    </div>
  );
}

function unavailableMessage(availability: DigestSettings['availability']) {
  if (availability === 'unverified_phone')
    return 'WhatsApp delivery requires a verified account phone. Phone verification is unavailable right now.';
  if (availability === 'unconfigured') return 'WhatsApp delivery is unavailable for this shop.';
}

function EnableWhatsAppDigestForm() {
  const save = useSaveWhatsAppDigestSettings();
  const form = useForm<EnableInput, unknown, EnableOutput>({
    resolver: zodResolver(enableWhatsAppDigestSchema),
    defaultValues: { enabled: true, phone: '' },
  });
  const submit = form.handleSubmit(async (values) => {
    form.clearErrors('root.server');
    try {
      await save.mutateAsync(values);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'WHATSAPP_DIGEST_VERIFIED_PHONE_REQUIRED')
        form.setError('phone', { message: 'Enter the mobile number verified on your account.' });
      else
        form.setError('root.server', {
          message: error instanceof Error ? error.message : 'Could not turn on WhatsApp delivery.',
        });
    }
  });
  return (
    <FormProvider {...form}>
      <form method="post" noValidate className="space-y-3" onSubmit={(event) => void submit(event)}>
        <p className="text-sm text-text-muted">
          Turn on delivery to receive shop summaries at your verified number. Your saved frequency
          still applies.
        </p>
        <FormField name="phone" label="Confirm your verified mobile number">
          {(control) => (
            <div className="flex max-w-xs items-center gap-2">
              <span aria-hidden="true" className="text-sm text-text-muted">
                +880
              </span>
              <Input
                {...control}
                {...form.register('phone')}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
              />
            </div>
          )}
        </FormField>
        {form.formState.errors.root?.server?.message ? (
          <p role="alert" className="text-sm text-danger">
            {form.formState.errors.root.server.message}
          </p>
        ) : null}
        <Button type="submit" disabled={save.isPending}>
          {save.isPending ? 'Turning on…' : 'Turn on WhatsApp digest'}
        </Button>
      </form>
    </FormProvider>
  );
}
