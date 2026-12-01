'use client';
import { useState } from 'react';

import { sendConversationTemplateSchema, type ConversationResponse } from '@dakly/contracts/chats';
import { bodyVariableCount, type WhatsAppTemplate } from '@dakly/contracts/whatsapp-templates';
import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import { useSendTemplateReply } from '../api/conversation-thread';
import { useReopenTemplates } from '../api/reopen-templates';
import { previewTemplate, sendableTemplates } from '../reply-template';

const parametersSchema = sendConversationTemplateSchema.shape.parameters;

export function TemplateReplyPanel({ conversation }: { conversation: ConversationResponse }) {
  const templates = useReopenTemplates();
  if (templates.isPending)
    return <p className="text-sm text-text-muted">Loading your WhatsApp templates</p>;
  const options = sendableTemplates(templates.data?.items ?? []);
  if (options.length === 0)
    return (
      <p role="status" className="text-sm text-text-muted">
        You have no approved utility template yet. Add one under WhatsApp templates and wait for
        Meta to approve it. Until then, wait for the customer to write again.
      </p>
    );
  return <TemplateForm conversationId={conversation.id} options={options} />;
}

function TemplateForm({
  conversationId,
  options,
}: {
  conversationId: string;
  options: WhatsAppTemplate[];
}) {
  const sending = useSendTemplateReply(conversationId);
  const [templateId, setTemplateId] = useState<string>();
  const [values, setValues] = useState<string[]>([]);
  const chosen = options.find((template) => template.id === templateId);
  const count = chosen ? Number(bodyVariableCount(chosen.body)) : 0;
  const parameters = Array.from({ length: count }, (_, index) => values[index] ?? '');
  const valid = chosen !== undefined && parametersSchema.safeParse(parameters).success;

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (chosen && valid)
          sending.mutate({ templateId: chosen.id, parameters: parameters.map((v) => v.trim()) });
      }}
    >
      <Label htmlFor="reopen-template">Template</Label>
      <Select
        value={templateId}
        onValueChange={(value) => {
          setTemplateId(value);
          setValues([]);
        }}
      >
        <SelectTrigger id="reopen-template">
          <SelectValue placeholder="Choose an approved template" />
        </SelectTrigger>
        <SelectContent>
          {options.map((template) => (
            <SelectItem key={template.id} value={template.id}>
              {template.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <VariableInputs values={parameters} onChange={setValues} />
      {chosen ? (
        <p className="rounded-md bg-surface-muted p-2 text-sm whitespace-pre-wrap">
          {previewTemplate(chosen, parameters)}
        </p>
      ) : null}
      {sending.error ? (
        <p role="alert" className="text-sm text-danger">
          {sending.error.message}
        </p>
      ) : null}
      <Button type="submit" disabled={!valid || sending.isPending}>
        Send template
      </Button>
    </form>
  );
}

function VariableInputs({
  values,
  onChange,
}: {
  values: string[];
  onChange: (values: string[]) => void;
}) {
  return values.map((value, index) => (
    <div key={index} className="space-y-1">
      <Label htmlFor={`reopen-variable-${index}`}>{`Variable {{${index + 1}}}`}</Label>
      <Input
        id={`reopen-variable-${index}`}
        value={value}
        maxLength={200}
        onChange={(event) =>
          onChange(values.map((old, at) => (at === index ? event.target.value : old)))
        }
      />
    </div>
  ));
}
