import { useState } from 'react';

import { isChannelSendable } from '@dakly/contracts/automations/catalogue';
import {
  type AutomationChannel,
  automationChannels,
  type AutomationStep,
  MAX_WAIT_MINUTES,
} from '@dakly/contracts/automations/graph';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { Sheet } from '@dakly/ui/sheet';
import { Textarea } from '@dakly/ui/textarea';

import { channelLabels } from '../automation-labels';
import type { ReplyWaitSource } from '../workflow-checks';
import { delayUnit, delayUnits, type DelayUnit, minutesPerUnit } from '../workflow-library';
import { WorkflowNoticeFields } from './workflow-notice-fields';
import { Field } from './workflow-panel-field';
import { PrivateReplyFields, PublicReplyFields } from './workflow-reply-fields';
import { WorkflowTaskFields } from './workflow-task-fields';
import { WhatsAppTemplateFields } from './workflow-whatsapp-template-fields';
import { smsAvailable } from '@/lib/messaging-channels';

type Props = {
  step: AutomationStep;
  number: number;
  replySources?: ReplyWaitSource[];
  onChange: (step: AutomationStep) => void;
  onClose: () => void;
};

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

type SendStep = Extract<AutomationStep, { kind: 'send' }>;
type WaitStep = Extract<AutomationStep, { kind: 'wait' }>;

function ChannelPicker({ step, onChange }: { step: SendStep; onChange: Props['onChange'] }) {
  // A channel that cannot send yet stays listed only when the step already holds it.
  const choices = automationChannels.filter(
    (channel) =>
      (isChannelSendable(channel) && (channel !== 'sms' || smsAvailable)) ||
      step.channels.includes(channel),
  );
  function toggle(channel: AutomationChannel) {
    const channels = step.channels.includes(channel)
      ? step.channels.filter((item) => item !== channel)
      : [...step.channels, channel];
    if (channels.length > 0) onChange({ ...step, channels });
  }
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Send on</legend>
      {choices.map((channel) => (
        <label key={channel} className="flex items-center gap-2">
          <Checkbox
            checked={step.channels.includes(channel)}
            onCheckedChange={() => toggle(channel)}
            disabled={step.channels.length === 1 && step.channels.includes(channel)}
          />
          {channelLabels[channel]}
          {channel === 'sms' && !smsAvailable ? ' · Coming soon' : ''}
        </label>
      ))}
      {step.channels.includes('instagram') && (
        <p className="text-sm text-text-muted">
          Instagram sends text only, with no reply buttons, and only within 24 hours of the
          customer’s last message.
        </p>
      )}
    </fieldset>
  );
}

function ChannelOrder({ step, onChange }: { step: SendStep; onChange: Props['onChange'] }) {
  if (step.channels.length < 2) return null;
  function moveUp(index: number) {
    const channels = [...step.channels];
    channels.splice(index - 1, 0, ...channels.splice(index, 1));
    onChange({ ...step, channels });
  }
  return (
    <fieldset>
      <legend className="text-sm font-medium">Channel order</legend>
      <ol className="space-y-1">
        {step.channels.map((channel, index) => (
          <li key={channel} className="flex items-center justify-between gap-2">
            <span>{channelLabels[channel]}</span>
            {index > 0 && (
              <Button variant="secondary" onClick={() => moveUp(index)}>
                Move {channelLabels[channel]} up
              </Button>
            )}
          </li>
        ))}
      </ol>
    </fieldset>
  );
}

function ReplyWaitFields({
  wait,
  sources,
  onChange,
}: {
  wait: Extract<WaitStep['wait'], { until: 'duration' | 'event' }>;
  sources: ReplyWaitSource[];
  onChange: (wait: WaitStep['wait']) => void;
}) {
  const duration = wait.until === 'duration';
  const minutes = duration ? wait.minutes : wait.timeoutMinutes;
  const choice = duration ? 'duration' : `reply:${wait.stepKey}`;
  function changeSource(value: string) {
    if (value === 'duration') {
      onChange({ until: 'duration', minutes });
      return;
    }
    const source = sources.find(({ key }) => `reply:${key}` === value);
    if (source)
      onChange({ until: 'event', event: 'replied', stepKey: source.key, timeoutMinutes: minutes });
  }
  return (
    <>
      {(sources.length > 0 || !duration) && (
        <Field label="Continue after">
          <Select value={choice} onValueChange={changeSource}>
            <SelectTrigger aria-label="Continue after">
              <SelectValue placeholder="Choose a message" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="duration">Time passes</SelectItem>
              {sources.map(({ key, number }) => (
                <SelectItem key={key} value={`reply:${key}`}>
                  Reply to step {number}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      <DelayFields
        label={duration ? 'Wait for' : 'Give up after'}
        minutes={minutes}
        onChange={(minutes) =>
          onChange(duration ? { ...wait, minutes } : { ...wait, timeoutMinutes: minutes })
        }
      />
    </>
  );
}

function WaitFields({
  step,
  replySources,
  onChange,
}: {
  step: WaitStep;
  replySources: ReplyWaitSource[];
  onChange: Props['onChange'];
}) {
  const { wait } = step;
  if (wait.until === 'duration' || (wait.until === 'event' && wait.event === 'replied'))
    return (
      <ReplyWaitFields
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
  if (wait.until === 'window_closing')
    return (
      <Field label="Minutes before the chat window closes">
        <Input
          type="number"
          min={1}
          max={23 * 60}
          aria-label="Minutes before"
          value={Number.isNaN(wait.minutesBefore) ? '' : wait.minutesBefore}
          onChange={(event) =>
            onChange({ ...step, wait: { ...wait, minutesBefore: event.target.valueAsNumber } })
          }
        />
      </Field>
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

function SendFields({
  step,
  onChange,
}: {
  step: Extract<AutomationStep, { kind: 'send' }>;
  onChange: Props['onChange'];
}) {
  const { text, messengerText } = step.message;
  const label = messengerText === undefined ? 'Message' : 'Fallback message';
  return (
    <>
      <ChannelPicker step={step} onChange={onChange} />
      {messengerText === undefined ? null : (
        <Field
          label="Messenger message"
          error={messengerText.trim() ? undefined : 'Write the Messenger message.'}
        >
          <Textarea
            aria-label="Messenger message"
            value={messengerText}
            maxLength={640}
            aria-invalid={!messengerText.trim()}
            onChange={(event) =>
              onChange({ ...step, message: { ...step.message, messengerText: event.target.value } })
            }
          />
        </Field>
      )}
      <Field label={label} error={text.trim() ? undefined : 'Write the message.'}>
        <Textarea
          aria-label={label}
          value={text}
          maxLength={1024}
          aria-invalid={!text.trim()}
          onChange={(event) =>
            onChange({ ...step, message: { ...step.message, text: event.target.value } })
          }
        />
      </Field>
      <label className="flex items-center gap-2">
        <Checkbox
          checked={step.message.trackLinks ?? false}
          onCheckedChange={(checked) =>
            onChange({ ...step, message: { ...step.message, trackLinks: checked === true } })
          }
        />
        Track links in plain-text messages
      </label>
      {step.channels.includes('whatsapp') && (
        <WhatsAppTemplateFields step={step} onChange={onChange} />
      )}
      <ChannelOrder step={step} onChange={onChange} />
    </>
  );
}

function ActionFields({
  step,
  onChange,
}: {
  step: Extract<AutomationStep, { kind: 'action' }>;
  onChange: Props['onChange'];
}) {
  if (step.action.action === 'add_tag' || step.action.action === 'remove_tag') {
    const { tag, action: kind } = step.action;
    return (
      <Field label="Tag" error={tag.trim() ? undefined : 'Write the tag.'}>
        <Input
          aria-label="Tag"
          value={tag}
          maxLength={50}
          aria-invalid={!tag.trim()}
          onChange={(event) =>
            onChange({ ...step, action: { action: kind, tag: event.target.value } })
          }
        />
      </Field>
    );
  }
  if (step.action.action === 'reply_to_comment')
    return (
      <PublicReplyFields
        action={step.action}
        onChange={(action) => onChange({ ...step, action })}
      />
    );
  if (step.action.action === 'send_private_reply')
    return (
      <PrivateReplyFields
        action={step.action}
        onChange={(action) => onChange({ ...step, action })}
      />
    );
  if (step.action.action === 'create_task')
    return (
      <WorkflowTaskFields
        title={step.action.title}
        onChange={(title) => onChange({ ...step, action: { action: 'create_task', title } })}
      />
    );
  if (step.action.action === 'notify_team')
    return (
      <WorkflowNoticeFields
        text={step.action.text}
        onChange={(text) => onChange({ ...step, action: { action: 'notify_team', text } })}
      />
    );
  return null;
}

function stepFields({
  step,
  onChange,
  replySources = [],
}: Pick<Props, 'step' | 'onChange' | 'replySources'>) {
  if (step.kind === 'send') return <SendFields step={step} onChange={onChange} />;
  if (step.kind === 'wait')
    return <WaitFields step={step} replySources={replySources} onChange={onChange} />;
  if (step.kind === 'action') return <ActionFields step={step} onChange={onChange} />;
  return null;
}

export function WorkflowStepPanel({ step, number, replySources, onChange, onClose }: Props) {
  const fields = stepFields({ step, replySources, onChange });
  return (
    <Sheet
      open
      title={`Step ${number}`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Done</Button>}
    >
      <div className="space-y-4">
        {fields}
        {!fields && <p className="text-sm text-text-muted">This step has nothing to edit here.</p>}
      </div>
    </Sheet>
  );
}
