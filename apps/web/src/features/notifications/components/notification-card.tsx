'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowUpRight,
  ChartNoAxesCombined,
  Check,
  CreditCard,
  Lightbulb,
  ShieldCheck,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useId } from 'react';
import { useForm } from 'react-hook-form';

import {
  type NotificationCategory,
  type NotificationResponse,
  type NotificationStatus,
  snoozeNotificationSchema,
  type SnoozeNotificationInput,
} from '@dakly/contracts/notifications';
import { Badge, type BadgeProps } from '@dakly/ui/badge';
import { Button, buttonVariants } from '@dakly/ui/button';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';

import { useMarkNotificationDone } from '../api/mark-notification-done';
import { useMarkNotificationSeen } from '../api/mark-notification-seen';
import { useSnoozeNotification } from '../api/snooze-notification';
import { formatDateTime, formatShortDate } from '@/lib/format-date';

const statusBadges: Record<NotificationStatus, { label: string; variant: BadgeProps['variant'] }> =
  {
    new: { label: 'New', variant: 'info' },
    seen: { label: 'Seen', variant: 'neutral' },
    snoozed: { label: 'Snoozed', variant: 'warning' },
    done: { label: 'Done', variant: 'success' },
  };

const categoryIcons: Record<NotificationCategory, { icon: LucideIcon; className: string }> = {
  activity: { icon: ChartNoAxesCombined, className: 'bg-success-soft text-success' },
  sell_more: { icon: Lightbulb, className: 'bg-primary-soft text-action-hover' },
  fix_now: { icon: TriangleAlert, className: 'bg-danger-soft text-danger' },
  billing: { icon: CreditCard, className: 'bg-info-soft text-info' },
  security: { icon: ShieldCheck, className: 'bg-ai-soft text-ai' },
};

export function NotificationCard({ notification }: { notification: NotificationResponse }) {
  const badge = statusBadges[notification.status];
  const { icon: Icon, className } = categoryIcons[notification.category];
  const { snoozedUntil, status, createdAt } = notification;
  const snoozed = status === 'snoozed' && snoozedUntil;
  return (
    <article className="flex items-start gap-3 p-3 sm:p-4">
      <span
        aria-hidden="true"
        className={cn('grid size-10 shrink-0 place-items-center rounded-lg', className)}
      >
        <Icon size={18} strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h4 className="font-semibold wrap-anywhere">{notification.title}</h4>
          <Badge variant={badge.variant}>{badge.label}</Badge>
        </div>
        <p className="mt-1 text-sm wrap-anywhere text-text-muted">
          {notification.body ? `${notification.body} · ` : null}
          <time dateTime={snoozed || createdAt} title={formatDateTime(snoozed || createdAt)}>
            {snoozed ? `Snoozed until ${formatDateTime(snoozed)}` : formatShortDate(createdAt)}
          </time>
        </p>
        {status === 'done' ? (
          <NotificationLink notification={notification} className="mt-2" />
        ) : (
          <NotificationActions notification={notification} />
        )}
      </div>
    </article>
  );
}

function NotificationActions({ notification }: { notification: NotificationResponse }) {
  const seen = useMarkNotificationSeen(notification.id);
  const done = useMarkNotificationDone(notification.id);
  const snooze = useSnoozeNotification(notification.id);
  const error = seen.error ?? done.error ?? snooze.error;
  const pending = seen.isPending || done.isPending || snooze.isPending;

  return (
    <div className="mt-2 space-y-2">
      <div className="flex flex-wrap items-start gap-x-2">
        <NotificationLink notification={notification} />
        <Button
          variant="secondary"
          className="px-2"
          aria-label="Done"
          title="Mark done"
          disabled={pending}
          onClick={() => done.mutate()}
        >
          <Check size={16} strokeWidth={1.75} aria-hidden="true" />
        </Button>
        {notification.status === 'new' ? (
          <Button
            variant="link"
            className="px-2 text-sm"
            disabled={pending}
            onClick={() => seen.mutate()}
          >
            Mark seen
          </Button>
        ) : null}
        <details>
          <summary className="inline-flex min-h-10 items-center rounded-md px-2 text-sm font-medium text-action hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            Snooze
          </summary>
          <SnoozeForm pending={pending} onSnooze={(input) => snooze.mutate(input)} />
        </details>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error.message}
        </p>
      ) : null}
    </div>
  );
}

function NotificationLink({
  notification,
  className,
}: {
  notification: NotificationResponse;
  className?: string;
}) {
  if (!notification.actionUrl) return null;
  const secondary = notification.category === 'activity' || notification.status === 'done';
  return (
    <Link
      href={notification.actionUrl}
      className={cn(
        buttonVariants({ variant: secondary ? 'secondary' : 'primary' }),
        'px-3 text-sm',
        className,
      )}
    >
      Open
      <ArrowUpRight size={16} strokeWidth={1.75} aria-hidden="true" />
    </Link>
  );
}

type SnoozeFormProps = {
  pending: boolean;
  onSnooze: (input: SnoozeNotificationInput) => void;
};
function SnoozeForm({ pending, onSnooze }: SnoozeFormProps) {
  const id = useId();
  const form = useForm<SnoozeNotificationInput>({
    resolver: zodResolver(snoozeNotificationSchema),
    defaultValues: { until: '' },
  });
  const error = form.formState.errors.until;
  return (
    <form method="post" className="mt-2 space-y-2" onSubmit={form.handleSubmit(onSnooze)}>
      <label htmlFor={id} className="block font-medium">
        Snooze until
      </label>
      <Input
        id={id}
        type="datetime-local"
        required
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        // datetime-local has no zone, so the browser reads it as local time and sends UTC.
        {...form.register('until', {
          setValueAs: (value: string) => (value ? new Date(value).toISOString() : value),
        })}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-danger">
          {error.message}
        </p>
      ) : null}
      <Button type="submit" variant="secondary" loading={pending}>
        Snooze
      </Button>
    </form>
  );
}
