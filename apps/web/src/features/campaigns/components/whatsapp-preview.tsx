'use client';

import Image from 'next/image';
import { useFormContext, useWatch } from 'react-hook-form';

import type { WhatsAppDraftInput } from './use-whatsapp-draft-form';
import { useSelectedTemplate } from './whatsapp-content-fields';
import { fillTemplateBody } from '@/lib/fill-template-body';

export function WhatsAppPreview() {
  const { control } = useFormContext<WhatsAppDraftInput>();
  const variables = useWatch({ control, name: 'variables' });
  const imageUrl = useWatch({ control, name: 'imageUrl' });
  const template = useSelectedTemplate();
  return (
    <aside
      aria-label="Message preview"
      className="min-w-0 space-y-2 rounded-lg border border-border bg-surface-muted p-4"
    >
      <p className="text-sm font-semibold">What customers will see</p>
      {template ? (
        <div className="overflow-hidden rounded-lg border border-border bg-surface">
          {template.headerFormat === 'image' &&
            imageUrl.startsWith('https://') &&
            URL.canParse(imageUrl) && (
              <Image
                src={imageUrl}
                alt="Header"
                width={480}
                height={320}
                unoptimized
                className="max-h-60 w-full object-cover"
              />
            )}
          <div className="space-y-2 p-3 text-sm wrap-anywhere whitespace-pre-wrap">
            {template.headerText && <p className="font-semibold">{template.headerText}</p>}
            <p>
              {fillTemplateBody(
                template.body,
                variables.map((variable) => variable?.value),
              )}
            </p>
            {template.footer && <p className="text-text-muted">{template.footer}</p>}
          </div>
          {template.buttons.map(({ text }) => (
            <p
              key={text}
              className="border-t border-border px-3 py-2 text-center text-sm font-semibold text-action"
            >
              {text}
            </p>
          ))}
        </div>
      ) : (
        <p className="rounded-lg border border-border bg-surface p-3 text-sm text-text-muted">
          Choose a template to see the message.
        </p>
      )}
    </aside>
  );
}
