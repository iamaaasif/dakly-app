import { isChannelSendable } from '@dakly/contracts/automations/catalogue';
import {
  type AutomationChannel,
  automationChannels,
  type AutomationStep,
} from '@dakly/contracts/automations/graph';
import { backInStockProductField } from '@dakly/contracts/automations/text';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { Input } from '@dakly/ui/input';
import { Sheet } from '@dakly/ui/sheet';
import { Textarea } from '@dakly/ui/textarea';

import { channelLabels } from '../automation-labels';
import type { EventWaitSource } from '../workflow-checks';
import { WorkflowNoticeFields } from './workflow-notice-fields';
import { Field } from './workflow-panel-field';
import { PrivateReplyFields, PublicReplyFields } from './workflow-reply-fields';
import { WorkflowSplitFields } from './workflow-split-fields';
import { WorkflowTaskFields } from './workflow-task-fields';
import { WaitFields } from './workflow-wait-fields';
import { WhatsAppTemplateFields } from './workflow-whatsapp-template-fields';
import { smsAvailable } from '@/lib/messaging-channels';

type Props = {
  step: AutomationStep;
  number: number;
  eventSources?: EventWaitSource[];
  onChange: (step: AutomationStep) => void;
  onClose: () => void;
};

type SendStep = Extract<AutomationStep, { kind: 'send' }>;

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
      {step.channels.some((channel) => channel !== 'sms') && <ProductRecommendationHint />}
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

function ProductRecommendationHint() {
  return (
    <p className="text-sm text-text-muted">
      Use <code>{'{recommended_product}'}</code> for an in-stock item in the last delivered
      product’s category, or <code>{'{bought_together_product}'}</code> for an item ordered with it.
      In a marketing message, use <code>{backInStockProductField}</code> for an available item from
      this customer’s waiting list. Messages with this field require send approval. The step stops
      if no item qualifies.
    </p>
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
  if (step.action.action === 'hand_to_person')
    return (
      <p className="text-sm text-text-muted">
        Moves the customer’s active conversation to Needs you in Chats.
      </p>
    );
  return null;
}

function stepFields({
  step,
  onChange,
  eventSources = [],
}: Pick<Props, 'step' | 'onChange' | 'eventSources'>) {
  if (step.kind === 'send') return <SendFields step={step} onChange={onChange} />;
  if (step.kind === 'wait')
    return <WaitFields step={step} eventSources={eventSources} onChange={onChange} />;
  if (step.kind === 'condition')
    return <WorkflowSplitFields step={step} eventSources={eventSources} onChange={onChange} />;
  if (step.kind === 'action') return <ActionFields step={step} onChange={onChange} />;
  return null;
}

export function WorkflowStepPanel({ step, number, eventSources, onChange, onClose }: Props) {
  const fields = stepFields({ step, eventSources, onChange });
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
