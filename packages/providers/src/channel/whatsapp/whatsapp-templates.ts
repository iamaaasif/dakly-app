import { z } from 'zod';

import {
  MetaRequestError,
  type WhatsAppTemplate,
  type WhatsAppTemplateButton,
  type WhatsAppTemplateContent,
} from '../channel-driver';
import { graphRequest } from '../meta/meta-graph-request';

const requestTimeoutMs = 10_000;
const pageLimit = '100';
const maxPages = 20;
const uploadTimeoutMs = 30_000;

const componentSchema = z.looseObject({
  type: z.string(),
  format: z.string().optional(),
  text: z.string().optional(),
  example: z.looseObject({ body_text: z.array(z.array(z.string())).optional() }).optional(),
  buttons: z
    .array(z.looseObject({ type: z.string(), text: z.string(), url: z.string().optional() }))
    .optional(),
});

const templatesSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      language: z.string().min(1),
      category: z.string(),
      status: z.string(),
      rejected_reason: z.string().nullish(),
      quality_score: z.object({ score: z.string().nullish() }).nullish(),
      components: z.array(componentSchema).default([]),
    }),
  ),
  paging: z
    .object({
      cursors: z.object({ after: z.string().min(1).optional() }).optional(),
      next: z.string().optional(),
    })
    .optional(),
});

const submitSchema = z.object({ id: z.string().min(1), status: z.string().optional() });
const editSchema = z.object({ success: z.boolean() });

const statuses: Record<string, WhatsAppTemplate['status']> = {
  APPROVED: 'approved',
  REJECTED: 'rejected',
  PAUSED: 'paused',
  DISABLED: 'disabled',
  PENDING_DELETION: 'disabled',
  DELETED: 'disabled',
};

export function templateStatus(status: string | undefined): WhatsAppTemplate['status'] {
  return (status && statuses[status.toUpperCase()]) || 'pending';
}

function qualityRating(score: string | null | undefined): WhatsAppTemplate['qualityRating'] {
  const lower = score?.toLowerCase();
  return lower === 'green' || lower === 'yellow' || lower === 'red' ? lower : 'unknown';
}

const categories = ['marketing', 'utility', 'authentication'] as const;

function templateCategory(category: string): WhatsAppTemplate['category'] {
  const lower = category.toLowerCase();
  return categories.find((known) => known === lower) ?? 'marketing';
}

function fromMetaButton(button: {
  type: string;
  text: string;
  url?: string;
}): WhatsAppTemplateButton | null {
  if (button.type === 'QUICK_REPLY') return { type: 'quick_reply', text: button.text };
  if (button.type === 'URL' && button.url)
    return { type: 'url', text: button.text, url: button.url };
  return null;
}

type Component = z.infer<typeof componentSchema>;

const mediaFormats: Record<string, 'image' | 'video' | 'document'> = {
  IMAGE: 'image',
  VIDEO: 'video',
  DOCUMENT: 'document',
};

function readHeader(components: Component[]) {
  const header = components.find(({ type }) => type === 'HEADER');
  return {
    headerText: header?.format === 'TEXT' ? (header.text ?? null) : null,
    hasMediaHeader: header !== undefined && header.format !== 'TEXT',
    headerFormat: mediaFormats[header?.format?.toUpperCase() ?? ''] ?? null,
  };
}

function readBody(components: Component[]) {
  const body = components.find(({ type }) => type === 'BODY');
  return { body: body?.text ?? '', bodyExamples: body?.example?.body_text?.[0] ?? [] };
}

function readComponents(components: Component[]) {
  const buttons = components.find(({ type }) => type === 'BUTTONS')?.buttons ?? [];
  return {
    ...readBody(components),
    footer: components.find(({ type }) => type === 'FOOTER')?.text ?? null,
    ...readHeader(components),
    buttons: buttons.flatMap((button) => fromMetaButton(button) ?? []),
  };
}

function fromMetaTemplate(
  template: z.infer<typeof templatesSchema>['data'][number],
): WhatsAppTemplate {
  return {
    externalId: template.id,
    name: template.name,
    language: template.language,
    category: templateCategory(template.category),
    status: templateStatus(template.status),
    rejectionReason:
      template.rejected_reason && template.rejected_reason !== 'NONE'
        ? template.rejected_reason
        : null,
    qualityRating: qualityRating(template.quality_score?.score),
    ...readComponents(template.components),
  };
}

export async function listWhatsAppTemplates(
  accessToken: string,
  wabaId: string,
): Promise<WhatsAppTemplate[]> {
  const templates: WhatsAppTemplate[] = [];
  let after: string | undefined;
  for (let page = 0; page < maxPages; page += 1) {
    const response = await graphRequest(
      `${encodeURIComponent(wabaId)}/message_templates`,
      {
        fields: 'id,name,language,category,status,rejected_reason,quality_score,components',
        limit: pageLimit,
        ...(after && { after }),
      },
      templatesSchema,
      { accessToken, signal: AbortSignal.timeout(requestTimeoutMs) },
    );
    templates.push(...response.data.map(fromMetaTemplate));
    after = response.paging?.next ? response.paging.cursors?.after : undefined;
    if (!after) return templates;
  }
  // A list this long means Meta is not ending the pages; a partial list must not delete anything.
  throw new MetaRequestError('invalid_response');
}

type SubmittedContent = Pick<
  WhatsAppTemplateContent,
  'body' | 'bodyExamples' | 'footer' | 'buttons'
>;

function toMetaComponents(
  { body, bodyExamples, footer, buttons }: SubmittedContent,
  headerHandle?: string,
) {
  return [
    ...(headerHandle
      ? [{ type: 'HEADER', format: 'IMAGE', example: { header_handle: [headerHandle] } }]
      : []),
    {
      type: 'BODY',
      text: body,
      ...(bodyExamples.length > 0 && { example: { body_text: [bodyExamples] } }),
    },
    ...(footer ? [{ type: 'FOOTER', text: footer }] : []),
    ...(buttons.length > 0
      ? [
          {
            type: 'BUTTONS',
            buttons: buttons.map((button) =>
              button.type === 'url'
                ? { type: 'URL', text: button.text, url: button.url }
                : { type: 'QUICK_REPLY', text: button.text },
            ),
          },
        ]
      : []),
  ];
}

export async function submitWhatsAppTemplate(
  accessToken: string,
  wabaId: string,
  template: WhatsAppTemplateContent & { name: string; headerHandle?: string },
): Promise<{ externalId: string; status: WhatsAppTemplate['status'] }> {
  const response = await graphRequest(
    `${encodeURIComponent(wabaId)}/message_templates`,
    {},
    submitSchema,
    {
      method: 'POST',
      accessToken,
      signal: AbortSignal.timeout(requestTimeoutMs),
      body: JSON.stringify({
        name: template.name,
        language: template.language,
        category: template.category.toUpperCase(),
        components: toMetaComponents(template, template.headerHandle),
      }),
    },
  );
  return { externalId: response.id, status: templateStatus(response.status) };
}

const uploadSessionSchema = z.object({ id: z.string().min(1) });
const uploadedFileSchema = z.object({ h: z.string().min(1) });

type UploadedExample = { bytes: Uint8Array; contentType: 'image/jpeg' | 'image/png' };

export async function uploadWhatsAppTemplateExample(
  appId: string,
  accessToken: string,
  file: UploadedExample,
): Promise<string> {
  const session = await graphRequest(
    `${encodeURIComponent(appId)}/uploads`,
    {
      file_length: String(file.bytes.byteLength),
      file_type: file.contentType,
      file_name: file.contentType === 'image/png' ? 'header.png' : 'header.jpg',
    },
    uploadSessionSchema,
    { method: 'POST', accessToken, signal: AbortSignal.timeout(requestTimeoutMs) },
  );
  // The bytes go to the session id with Meta's older OAuth header; one call sends the whole file.
  // The id looks like upload:<id>?sig=<signature>; the colon must not read as a URL scheme and the
  // signature belongs in the query.
  const [sessionPath = '', signature] = session.id.split('?');
  const uploaded = await graphRequest(
    encodeURIComponent(sessionPath),
    Object.fromEntries(new URLSearchParams(signature)),
    uploadedFileSchema,
    {
      method: 'POST',
      signal: AbortSignal.timeout(uploadTimeoutMs),
      body: file.bytes,
      headers: { authorization: `OAuth ${accessToken}`, file_offset: '0' },
    },
  );
  return uploaded.h;
}

export async function editWhatsAppTemplate(
  accessToken: string,
  externalId: string,
  template: SubmittedContent & { category: 'marketing' | 'utility' },
): Promise<void> {
  const response = await graphRequest(encodeURIComponent(externalId), {}, editSchema, {
    method: 'POST',
    accessToken,
    signal: AbortSignal.timeout(requestTimeoutMs),
    body: JSON.stringify({
      category: template.category.toUpperCase(),
      components: toMetaComponents(template),
    }),
  });
  if (!response.success) throw new MetaRequestError('rejected');
}
