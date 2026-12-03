import { useState } from 'react';

import { type AutomationStep, MAX_WAIT_MINUTES } from '@dakly/contracts/automations/graph';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import type { ReplyWaitSource } from '../workflow-checks';
import { delayUnit, delayUnits, type DelayUnit, minutesPerUnit } from '../workflow-library';
import { Field } from './workflow-panel-field';

type WaitStep = Extract<AutomationStep, { kind: 'wait' }>;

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
  wait: Extract<WaitStep['wait'], { until: 'duration' | 'event' | 'window_closing' }>;
  sources: ReplyWaitSource[];
  onChange: (wait: WaitStep['wait']) => void;
}) {
  const duration = wait.until === 'duration';
  let minutes = DEFAULT_CUTOFF_MINUTES;
  if (duration) minutes = wait.minutes;
  if (wait.until === 'event') minutes = wait.timeoutMinutes;
  const choice = wait.until === 'event' ? `reply:${wait.stepKey}` : wait.until;
  function changeSource(value: string) {
    if (value === 'duration') return onChange({ until: 'duration', minutes });
    if (value === 'window_closing')
      return onChange({ until: 'window_closing', minutesBefore: DEFAULT_CUTOFF_MINUTES });
    const source = sources.find(({ key }) => `reply:${key}` === value);
    if (source)
      onChange({ until: 'event', event: 'replied', stepKey: source.key, timeoutMinutes: minutes });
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
            {sources.map(({ key, number }) => (
              <SelectItem key={key} value={`reply:${key}`}>
                Reply to step {number}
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
  replySources,
  onChange,
}: {
  step: WaitStep;
  replySources: ReplyWaitSource[];
  onChange: (step: WaitStep) => void;
}) {
  const { wait } = step;
  if (
    wait.until === 'duration' ||
    wait.until === 'window_closing' ||
    (wait.until === 'event' && wait.event === 'replied')
  )
    return (
      <WaitModeFields
        wait={wait}
        sources={replySources}
        onChange={(wait) => onChange({ ...step, wait })}
      />
    );
  if (wait.until === 'event')
    return (
      <DelayFields
        label="Give up after"
        minutes={wait.timeoutMinutes}
        onChange={(timeoutMinutes) => onChange({ ...step, wait: { ...wait, timeoutMinutes } })}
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
