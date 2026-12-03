import { useState } from 'react';

import { type AutomationStep, MAX_WAIT_MINUTES } from '@dakly/contracts/automations/graph';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import type { EventWaitSource } from '../workflow-checks';
import { delayUnit, delayUnits, type DelayUnit, minutesPerUnit } from '../workflow-library';
import { Field } from './workflow-panel-field';

type WaitStep = Extract<AutomationStep, { kind: 'wait' }>;
type ConfigurableWait = Extract<
  WaitStep['wait'],
  { until: 'duration' | 'event' | 'window_closing' }
>;

function DelayFields({
  label,
  minutes,
  onChange,
}: {
  label: string;
  minutes: number;
  onChange: (minutes: number) => void;
}) {
  const [unit, setUnit] = useState<DelayUnit>(delayUnit(minutes));
  const [amount, setAmount] = useState(String(minutes / minutesPerUnit[unit]));
  const total = Number(amount) * minutesPerUnit[unit];
  const valid = Number.isInteger(total) && total >= 1 && total <= MAX_WAIT_MINUTES;
  function change(nextAmount: string, nextUnit: DelayUnit) {
    setAmount(nextAmount);
    setUnit(nextUnit);
    const next = Number(nextAmount) * minutesPerUnit[nextUnit];
    if (Number.isInteger(next) && next >= 1 && next <= MAX_WAIT_MINUTES) onChange(next);
  }
  return (
    <Field label={label} error={valid ? undefined : 'Wait between 1 minute and 90 days.'}>
      <div className="flex gap-2">
        <Input
          type="number"
          min={1}
          aria-label="Amount"
          value={amount}
          aria-invalid={!valid}
          onChange={(event) => change(event.target.value, unit)}
        />
        <Select
          value={unit}
          onValueChange={(next) => {
            const chosen = delayUnits.find((item) => item === next);
            if (chosen) change(amount, chosen);
          }}
        >
          <SelectTrigger aria-label="Unit" className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {delayUnits.map((item) => (
              <SelectItem key={item} value={item}>
                {item}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Field>
  );
}

const DEFAULT_CUTOFF_MINUTES = 30;
const MAX_CUTOFF_MINUTES = 23 * 60;

function waitMinutes(wait: ConfigurableWait) {
  if (wait.until === 'duration') return wait.minutes;
  return wait.until === 'event' ? wait.timeoutMinutes : DEFAULT_CUTOFF_MINUTES;
}

function CutoffMinutes({
  minutes,
  onChange,
}: {
  minutes: number;
  onChange: (value: number) => void;
}) {
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_CUTOFF_MINUTES;
  return (
    <Field
      label="Minutes before the send cutoff"
      hint="The workflow continues immediately if the cutoff has passed or no Messenger window is open."
      error={valid ? undefined : 'Enter a whole number from 1 to 1,380.'}
    >
      <Input
        type="number"
        min={1}
        max={MAX_CUTOFF_MINUTES}
        aria-label="Minutes before"
        aria-invalid={!valid}
        value={Number.isNaN(minutes) ? '' : minutes}
        onChange={(event) => onChange(event.target.valueAsNumber)}
      />
    </Field>
  );
}

function WaitModeFields({
  wait,
  sources,
  onChange,
}: {
  wait: ConfigurableWait;
  sources: EventWaitSource[];
  onChange: (wait: WaitStep['wait']) => void;
}) {
  const duration = wait.until === 'duration';
  const minutes = waitMinutes(wait);
  const choice = wait.until === 'event' ? `${wait.event}:${wait.stepKey}` : wait.until;
  function changeSource(value: string) {
    if (value === 'duration') return onChange({ until: 'duration', minutes });
    if (value === 'window_closing')
      return onChange({ until: 'window_closing', minutesBefore: DEFAULT_CUTOFF_MINUTES });
    const source = sources.find(({ event, key }) => `${event}:${key}` === value);
    if (source)
      onChange({
        until: 'event',
        event: source.event,
        stepKey: source.key,
        timeoutMinutes: minutes,
      });
  }
  return (
    <>
      <Field label="Continue after">
        <Select value={choice} onValueChange={changeSource}>
          <SelectTrigger aria-label="Continue after">
            <SelectValue placeholder="Choose when to continue" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="duration">Time passes</SelectItem>
            <SelectItem value="window_closing">Messenger window is about to close</SelectItem>
            {sources.map(({ event, key, number }) => (
              <SelectItem key={`${event}:${key}`} value={`${event}:${key}`}>
                {event === 'replied' ? 'Reply to step' : 'Tap link in step'} {number}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {wait.until === 'window_closing' ? (
        <CutoffMinutes
          minutes={wait.minutesBefore}
          onChange={(minutesBefore) => onChange({ ...wait, minutesBefore })}
        />
      ) : (
        <DelayFields
          label={duration ? 'Wait for' : 'Give up after'}
          minutes={minutes}
          onChange={(minutes) =>
            onChange(duration ? { ...wait, minutes } : { ...wait, timeoutMinutes: minutes })
          }
        />
      )}
    </>
  );
}

export function WaitFields({
  step,
  eventSources,
  onChange,
}: {
  step: WaitStep;
  eventSources: EventWaitSource[];
  onChange: (step: WaitStep) => void;
}) {
  const { wait } = step;
  if (wait.until === 'duration' || wait.until === 'window_closing' || wait.until === 'event')
    return (
      <WaitModeFields
        wait={wait}
        sources={eventSources}
        onChange={(wait) => onChange({ ...step, wait })}
      />
    );
  return (
    <Field label="Time of day">
      <Input
        type="time"
        aria-label="Time of day"
        value={wait.time}
        onChange={(event) => onChange({ ...step, wait: { ...wait, time: event.target.value } })}
      />
    </Field>
  );
}
