'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import {
  Controller,
  FormProvider,
  useForm,
  type Control,
  type UseFormRegister,
} from 'react-hook-form';
import type { z } from 'zod';

import {
  notificationPreferencesSchema,
  type NotificationPreferences,
} from '@dakly/contracts/stores';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { QueryError } from '@dakly/ui/query-error';
import { Skeleton } from '@dakly/ui/skeleton';
import { useToast } from '@dakly/ui/toast';

import {
  useNotificationPreferences,
  useSaveNotificationPreferences,
} from '../api/notification-preferences';
import { BrowserPushControl } from './browser-push-control';
import { WhatsAppDigestSettings } from './whatsapp-digest-settings';
import { smsAvailable } from '@/lib/messaging-channels';
import { useSessionContext } from '@/lib/session-context';

type PreferencesInput = z.input<typeof notificationPreferencesSchema>;
const channelLabels = { push: 'Push on this phone or computer', sms: 'SMS' } as const;
const digestLabels = { daily: 'Every day', weekly: 'Every week', off: 'Off' } as const;

export function NotificationPreferencesPanel() {
  const preferences = useNotificationPreferences();
  const { data: session } = useSessionContext();
  return (
    <section
      aria-labelledby="notification-preferences-heading"
      className="space-y-4 rounded-lg border border-border bg-surface p-4 md:p-6"
    >
      <div>
        <h2 id="notification-preferences-heading" className="text-lg font-semibold">
          Notifications
        </h2>
        <p className="mt-1 text-sm text-text-muted">
          Choose how Dakly reaches you. These choices are yours only.
        </p>
      </div>
      {preferences.isPending ? <Skeleton className="h-40 w-full" /> : null}
      {preferences.error ? (
        <QueryError
          message={preferences.error.message}
          onRetry={() => void preferences.refetch()}
        />
      ) : null}
      {preferences.data ? <PreferencesForm saved={preferences.data} /> : null}
      {session?.currentStore?.canTransferOwnership ? <WhatsAppDigestSettings /> : null}
    </section>
  );
}

function PreferencesForm({ saved }: { saved: NotificationPreferences }) {
  const showToast = useToast();
  const save = useSaveNotificationPreferences();
  const [saveError, setSaveError] = useState<string>();
  const form = useForm<PreferencesInput, unknown, NotificationPreferences>({
    resolver: zodResolver(notificationPreferencesSchema),
    values: saved,
  });
  const submit = form.handleSubmit(async (values) => {
    setSaveError(undefined);
    try {
      await save.mutateAsync(values);
      showToast('Notification choices saved.');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save your choices.');
    }
  });
  return (
    <FormProvider {...form}>
      <form onSubmit={(event) => void submit(event)} noValidate className="space-y-5">
        <FormField
          name="fixNowAlertAfterMinutes"
          label="Alert me about Fix now cards I have not opened after (minutes)"
          hint="From 15 minutes to 24 hours."
        >
          {(control) => (
            <Input
              {...control}
              {...form.register('fixNowAlertAfterMinutes', { valueAsNumber: true })}
              type="number"
              min={15}
              max={1440}
              inputMode="numeric"
              className="max-w-52"
            />
          )}
        </FormField>
        <ChannelsField control={form.control} />
        <BrowserPushControl />
        <DigestField register={form.register} />
        {saveError ? (
          <p role="alert" className="text-sm text-danger">
            {saveError}
          </p>
        ) : null}
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
      </form>
    </FormProvider>
  );
}

function ChannelsField({
  control,
}: {
  control: Control<PreferencesInput, unknown, NotificationPreferences>;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">Send the alert by</legend>
      <Controller
        control={control}
        name="fixNowAlertChannels"
        render={({ field }) => (
          <>
            {(['push', 'sms'] as const)
              .filter((channel) => channel !== 'sms' || smsAvailable)
              .map((channel) => (
                <label key={channel} className="flex min-h-10 items-center gap-3">
                  <Checkbox
                    checked={(field.value ?? []).includes(channel)}
                    onCheckedChange={(checked) =>
                      field.onChange(
                        checked
                          ? [...(field.value ?? []), channel]
                          : (field.value ?? []).filter((item) => item !== channel),
                      )
                    }
                  />
                  {channelLabels[channel]}
                </label>
              ))}
          </>
        )}
      />
    </fieldset>
  );
}

function DigestField({ register }: { register: UseFormRegister<PreferencesInput> }) {
  return (
    <fieldset className="space-y-2">
      <legend className="font-semibold">WhatsApp digest frequency</legend>
      {(['daily', 'weekly', 'off'] as const).map((digest) => (
        <label key={digest} className="flex min-h-10 items-center gap-3">
          <input
            type="radio"
            value={digest}
            {...register('digest')}
            className="size-5 accent-action"
          />
          {digestLabels[digest]}
        </label>
      ))}
    </fieldset>
  );
}
