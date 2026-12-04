'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { FormProvider, useForm, useFormContext, useWatch } from 'react-hook-form';

import {
  scheduleAnnouncementSchema,
  type Announcement,
  type ScheduleAnnouncementInput,
} from '@dakly/contracts/admin-announcements';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';
import { Textarea } from '@dakly/ui/textarea';

import {
  AnnouncementAudienceFields,
  announcementSelectClass,
} from './announcement-audience-fields';
import { adminApi } from '@/lib/api-client';

export function ScheduleAnnouncementForm({
  onClose,
  onSaved,
}: {
  onClose: () => void;
  onSaved: () => void;
}) {
  const form = useForm<ScheduleAnnouncementInput>({
    resolver: zodResolver(scheduleAnnouncementSchema),
    shouldUnregister: true,
    defaultValues: { kind: 'announcement', display: 'banner', audience: { kind: 'all' } },
  });
  const schedule = useMutation({
    mutationFn: (input: ScheduleAnnouncementInput) =>
      adminApi<Announcement>('announcements', input),
    onSuccess: onSaved,
  });

  return (
    <Dialog open title="New announcement" onClose={onClose} closeDisabled={schedule.isPending}>
      <FormProvider {...form}>
        <form
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit((input) => schedule.mutate(input))}
        >
          <fieldset disabled={schedule.isPending} className="space-y-4">
            <AnnouncementFormatFields />
            <AnnouncementAudienceFields />
            <div className="grid gap-3 sm:grid-cols-2">
              <AnnouncementTimeField name="startsAt" label="Starts (Dhaka time)" />
              <AnnouncementTimeField name="endsAt" label="Ends (Dhaka time)" />
            </div>
            <TranslationFields language="bangla" label="Bangla" />
            <TranslationFields language="english" label="English" />
            <FormField name="reason" label="Reason for the audit log">
              {(control) => <Textarea {...control} {...form.register('reason')} maxLength={500} />}
            </FormField>
          </fieldset>
          {schedule.error ? (
            <p role="alert" className="text-danger">
              {schedule.error.message}
            </p>
          ) : null}
          <Button type="submit" loading={schedule.isPending}>
            Schedule announcement
          </Button>
        </form>
      </FormProvider>
    </Dialog>
  );
}

function AnnouncementFormatFields() {
  const { control, register, setValue } = useFormContext<ScheduleAnnouncementInput>();
  const maintenance = useWatch({ control, name: 'kind' }) === 'maintenance';
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <FormField name="kind" label="Type">
        {(label) => (
          <select
            {...label}
            {...register('kind', {
              onChange: (event) => {
                if (event.target.value === 'maintenance')
                  setValue('display', 'banner', { shouldValidate: true });
              },
            })}
            className={announcementSelectClass}
          >
            <option value="announcement">Announcement</option>
            <option value="maintenance">Maintenance</option>
          </select>
        )}
      </FormField>
      <FormField name="display" label="Display">
        {(label) => (
          <select
            {...label}
            {...register('display')}
            disabled={maintenance}
            className={announcementSelectClass}
          >
            <option value="banner">Banner</option>
            <option value="modal">Modal</option>
          </select>
        )}
      </FormField>
    </div>
  );
}

function AnnouncementTimeField({ name, label }: { name: 'startsAt' | 'endsAt'; label: string }) {
  const { register } = useFormContext<ScheduleAnnouncementInput>();
  return (
    <FormField name={name} label={label}>
      {(control) => (
        <Input
          {...control}
          type="datetime-local"
          {...register(name, { setValueAs: (value: string) => (value ? value + ':00+06:00' : '') })}
        />
      )}
    </FormField>
  );
}

function TranslationFields({ language, label }: { language: 'bangla' | 'english'; label: string }) {
  const { register } = useFormContext<ScheduleAnnouncementInput>();
  const title = `${language}.title` as const;
  const body = `${language}.body` as const;
  return (
    <fieldset className="space-y-3 rounded-lg border border-border p-3">
      <legend className="px-1 font-medium">{label}</legend>
      <FormField name={title} label={`${label} title`}>
        {(control) => <Input {...control} {...register(title)} maxLength={120} />}
      </FormField>
      <FormField name={body} label={`${label} message`}>
        {(control) => <Textarea {...control} {...register(body)} maxLength={1000} />}
      </FormField>
    </fieldset>
  );
}
