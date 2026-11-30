'use client';

import type { ReactNode } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import type { CampaignApprovalFailureCode, CampaignChannel } from '@dakly/contracts/campaigns';
import { Badge } from '@dakly/ui/badge';
import { cn } from '@dakly/ui/cn';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';

import { useRecommendedTime } from '../api/campaign-recommended-time';
import { approvalFailureText, campaignChannelLabels } from '../campaign-labels';
import { scheduleProblem, type ScheduleInput } from './campaign-schedule';
import { dhakaDayKey, dhakaTimeOfDay, formatWeekdayDateTime } from '@/lib/format-date';

type ScheduleForm = { schedule: ScheduleInput };

type ScheduledChannel = Extract<CampaignChannel, 'sms' | 'messenger'>;

export function CampaignScheduleFields({
  channel,
  failureCode,
}: {
  channel: ScheduledChannel;
  failureCode: CampaignApprovalFailureCode | null;
}) {
  const { control } = useFormContext<ScheduleForm>();
  const schedule = useWatch({ control, name: 'schedule' });
  const recommended = useRecommendedTime(channel).data;
  const later = schedule.mode === 'later';
  const problem = scheduleProblem(schedule, channel, new Date());
  return (
    <>
      <div className="space-y-1">
        <h2 className="text-md font-semibold">When should it go out?</h2>
        <p className="text-text-muted">
          {recommended?.scheduledFor
            ? 'Send now, pick a time, or use the time that has worked best for your shop. Times are Bangladesh time.'
            : 'Send now or pick a time. Times are Bangladesh time.'}
        </p>
      </div>
      {failureCode && (
        <p role="alert" className="text-danger">
          {approvalFailureText[failureCode]}
        </p>
      )}
      <fieldset className="space-y-3">
        <legend className="sr-only">Send time</legend>
        {recommended?.scheduledFor && (
          <RecommendedChoice scheduledFor={recommended.scheduledFor} channel={channel} />
        )}
        <Choice mode="now" label="Send now" hint="Starts within a few minutes of your approval." />
        <Choice mode="later" label="Schedule for later" hint="Pick a date and time.">
          {later && <LaterFields problem={problem} />}
        </Choice>
      </fieldset>
      {later && problem && (
        <p id="schedule-problem" role="alert" className="text-sm text-danger">
          {problem}
        </p>
      )}
    </>
  );
}

function LaterFields({ problem }: { problem: string | undefined }) {
  const { register } = useFormContext<ScheduleForm>();
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor="schedule-date">Date</Label>
        <Input
          id="schedule-date"
          type="date"
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? 'schedule-problem' : undefined}
          {...register('schedule.date')}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="schedule-time">Time</Label>
        <Input
          id="schedule-time"
          type="time"
          aria-invalid={Boolean(problem)}
          aria-describedby={problem ? 'schedule-problem' : undefined}
          {...register('schedule.time')}
        />
      </div>
    </div>
  );
}

function RecommendedChoice({
  scheduledFor,
  channel,
}: {
  scheduledFor: string;
  channel: ScheduledChannel;
}) {
  const { data } = useRecommendedTime(channel);
  const reason =
    data?.basis === 'read'
      ? `when your customers read ${campaignChannelLabels[channel]} most`
      : 'when most of your messages reached customers';
  return (
    <Choice
      mode="recommended"
      label="Recommended time"
      tag="Suggested"
      hint={`${formatWeekdayDateTime(scheduledFor)} — ${reason}`}
      pick={{
        mode: 'recommended',
        date: dhakaDayKey(scheduledFor),
        time: dhakaTimeOfDay(scheduledFor),
      }}
    />
  );
}

function Choice({
  mode,
  label,
  hint,
  tag,
  pick,
  children,
}: {
  mode: ScheduleInput['mode'];
  label: string;
  hint: string;
  tag?: string;
  // What choosing this card writes to the form. The default keeps the date and time as they are.
  pick?: ScheduleInput;
  children?: ReactNode;
}) {
  const { setValue, control } = useFormContext<ScheduleForm>();
  const current = useWatch({ control, name: 'schedule' });
  const chosen = current.mode === mode;
  return (
    <label
      className={cn(
        'block min-h-14 cursor-pointer rounded-lg border bg-surface p-4 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus',
        chosen ? 'border-primary bg-primary-soft' : 'border-border',
      )}
    >
      <span className="flex items-start gap-3">
        <input
          type="radio"
          name="schedule-mode"
          value={mode}
          checked={chosen}
          onChange={() => setValue('schedule', pick ?? { ...current, mode }, { shouldDirty: true })}
          className="mt-1 size-4 accent-action"
        />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2 font-semibold">
            {label}
            {tag && (
              <Badge size="sm" className="bg-primary-soft text-action">
                {tag}
              </Badge>
            )}
          </span>
          <span className="block text-sm text-text-muted">{hint}</span>
        </span>
      </span>
      {children}
    </label>
  );
}
