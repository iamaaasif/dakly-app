import type { AutomationStep } from '@dakly/contracts/automations/graph';
import { weekdays } from '@dakly/contracts/automations/graph';

import type { MessagingService } from '../messaging/messaging.service';
import { DAY_MS, MINUTE_MS } from '../platform/time';
import type { StoresService } from '../stores/stores.service';
import type { AutomationEventWakeService } from './automation-event-wake.service';
import { MESSENGER_WINDOW_MS, type RunFacts, type StepResult } from './automation-step-rules';

type WaitStep = Extract<AutomationStep, { kind: 'wait' }>;
export type EventWaitScheduler = Pick<AutomationEventWakeService, 'scheduleEventWait'>;

export async function scheduleWait(
  input: {
    stepKey: string;
    step: WaitStep;
    now: Date;
    facts: Pick<RunFacts, 'storeId' | 'contactId' | 'runId'>;
  },
  {
    messaging,
    stores,
    eventWaits,
  }: {
    messaging: Pick<MessagingService, 'latestChatRoute'>;
    stores: Pick<StoresService, 'sendingSettings'>;
    eventWaits: EventWaitScheduler;
  },
): Promise<StepResult> {
  const eventWait = await eventWaits.scheduleEventWait(input);
  if (eventWait) return eventWait;
  const {
    stepKey,
    step,
    now,
    facts: { storeId, contactId },
  } = input;
  const { timeZone } = await stores.sendingSettings(storeId);
  const route =
    step.wait.until === 'window_closing'
      ? await messaging.latestChatRoute(storeId, contactId, 'messenger')
      : undefined;
  const closesAt = route && new Date(route.lastInboundAt.getTime() + MESSENGER_WINDOW_MS);
  return {
    run: {
      status: 'waiting',
      currentStepKey: step.next,
      wakeAt: wakeTime(step.wait, now, timeZone, closesAt),
    },
    step: { stepKey, kind: 'wait', outcome: 'scheduled' },
  };
}

// A send at the end of a wait checks quiet hours on its own.
function wakeTime(
  wait: WaitStep['wait'],
  now: Date,
  timeZone: string,
  messengerWindowClosesAt?: Date,
): Date {
  switch (wait.until) {
    case 'duration':
      return new Date(now.getTime() + wait.minutes * MINUTE_MS);
    case 'event':
      return new Date(now.getTime() + wait.timeoutMinutes * MINUTE_MS);
    case 'window_closing': {
      if (!messengerWindowClosesAt) return now;
      const beforeClosing = messengerWindowClosesAt.getTime() - wait.minutesBefore * MINUTE_MS;
      return beforeClosing > now.getTime() ? new Date(beforeClosing) : now;
    }
    case 'time_of_day':
      return nextLocalTime(now, timeZone, wait.time);
    case 'weekday':
      return nextLocalTime(now, timeZone, wait.time, weekdays.indexOf(wait.weekday));
  }
}

// Store time zones have no daylight saving (Asia/Dhaka), so every local day is 24 hours.
function nextLocalTime(now: Date, timeZone: string, time: string, weekday?: number): Date {
  const local = localDayAndTime(now, timeZone);
  const target = (Number(time.slice(0, 2)) * 60 + Number(time.slice(3))) * MINUTE_MS;
  const days = weekday === undefined ? 0 : (weekday - local.weekday + 7) % 7;
  let ahead = days * DAY_MS + target - local.intoDay;
  if (ahead < 0) ahead += weekday === undefined ? DAY_MS : 7 * DAY_MS;
  return new Date(now.getTime() + ahead);
}

function localDayAndTime(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    weekday: 'short',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? '';
  const seconds =
    (Number(part('hour')) * 60 + Number(part('minute'))) * 60 + Number(part('second'));
  return {
    weekday: weekdays.findIndex((day) => day === part('weekday').toLowerCase()),
    intoDay: seconds * 1000 + at.getUTCMilliseconds(),
  };
}
