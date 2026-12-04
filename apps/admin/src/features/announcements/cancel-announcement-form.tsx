'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { FormProvider, useForm } from 'react-hook-form';

import { cancelAnnouncementSchema, type Announcement } from '@dakly/contracts/admin-announcements';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Textarea } from '@dakly/ui/textarea';

import { adminApi } from '@/lib/api-client';

type Props = { announcement: Announcement; onClose: () => void; onSaved: () => void };

export function CancelAnnouncementForm({ announcement, onClose, onSaved }: Props) {
  const form = useForm<{ reason: string }>({ resolver: zodResolver(cancelAnnouncementSchema) });
  const cancel = useMutation({
    mutationFn: (input: { reason: string }) =>
      adminApi<Announcement>(`announcements/${announcement.id}/cancel`, input),
    onSuccess: onSaved,
  });
  return (
    <Dialog
      open
      title="Cancel announcement"
      subtitle={announcement.english.title}
      onClose={onClose}
      closeDisabled={cancel.isPending}
    >
      <FormProvider {...form}>
        <form
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit((input) => cancel.mutate(input))}
        >
          <FormField name="reason" label="Reason for the audit log">
            {(label) => (
              <Textarea
                {...label}
                {...form.register('reason')}
                maxLength={500}
                disabled={cancel.isPending}
              />
            )}
          </FormField>
          {cancel.error ? (
            <p role="alert" className="text-danger">
              {cancel.error.message}
            </p>
          ) : null}
          <Button type="submit" variant="danger" loading={cancel.isPending}>
            Cancel announcement
          </Button>
        </form>
      </FormProvider>
    </Dialog>
  );
}
