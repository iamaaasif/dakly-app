import { z } from 'zod';

import { templateStatuses, type messageCategories, type whatsappQualityRatings } from './campaigns';

type MessageCategory = (typeof messageCategories)[number];
type TemplateStatus = (typeof templateStatuses)[number];
type WhatsAppQualityRating = (typeof whatsappQualityRatings)[number];

export const whatsappTemplateLanguages = ['bn', 'en'] as const;
export type WhatsAppTemplateLanguage = (typeof whatsappTemplateLanguages)[number];

export const whatsappTemplateButtonSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('quick_reply'), text: z.string().trim().min(1).max(25) }),
  z.strictObject({
    type: z.literal('url'),
    text: z.string().trim().min(1).max(25),
    // Meta allows a variable in a button link, Dakly does not: a tracked link per recipient is built by the sender.
    url: z
      .url({ protocol: /^https$/ })
      .max(2000)
      .refine((url) => !url.includes('{{'), 'A button link cannot hold a variable'),
  }),
]);
export type WhatsAppTemplateButton = z.infer<typeof whatsappTemplateButtonSchema>;

const variablePattern = /\{\{(\d+)\}\}/g;

// Meta numbers variables {{1}}, {{2}} in order, wants a sample for each, and refuses a body that
// starts or ends with one.
export function bodyVariableCount(body: string): number | 'invalid' {
  const numbers = [...body.matchAll(variablePattern)].map((match) => Number(match[1]));
  const distinct = [...new Set(numbers)].sort((a, b) => a - b);
  if (distinct.some((number, index) => number !== index + 1)) return 'invalid';
  return distinct.length;
}

// The words a message shows once each {{n}} has its value.
export function renderTemplateBody(body: string, values: string[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (_, number: string) => values[Number(number) - 1] ?? '');
}

// The send carries body variables only, so a template whose header or button needs its own
// component (a media header, or a variable in the header or a button link) would fail at Meta.
export function bodyOnlyTemplate(template: {
  hasMediaHeader: boolean;
  headerText: string | null;
  buttons: WhatsAppTemplateButton[];
}) {
  return (
    !template.hasMediaHeader &&
    !template.headerText?.includes('{{') &&
    !template.buttons.some((button) => button.type === 'url' && button.url.includes('{{'))
  );
}

// A campaign also fills the picture of an image header, so that header is allowed.
export function campaignSendableTemplate(template: {
  hasMediaHeader: boolean;
  headerFormat: WhatsAppTemplate['headerFormat'];
  headerText: string | null;
  buttons: WhatsAppTemplateButton[];
}) {
  return bodyOnlyTemplate({
    ...template,
    hasMediaHeader: template.hasMediaHeader && template.headerFormat !== 'image',
  });
}

const templateContentShape = {
  category: z.enum(['marketing', 'utility']),
  body: z.string().trim().min(1).max(1024),
  bodyExamples: z.array(z.string().trim().min(1).max(200)).max(20),
  footer: z.string().trim().min(1).max(60).nullable(),
  buttons: z.array(whatsappTemplateButtonSchema).max(3),
};

type TemplateContent = {
  body: string;
  bodyExamples: string[];
  buttons: WhatsAppTemplateButton[];
};

function checkTemplateContent(input: TemplateContent, context: z.RefinementCtx) {
  const count = bodyVariableCount(input.body);
  if (count === 'invalid')
    context.addIssue({
      code: 'custom',
      path: ['body'],
      message: 'Number variables {{1}}, {{2}} in order, with no gaps',
    });
  else if (count !== input.bodyExamples.length)
    context.addIssue({
      code: 'custom',
      path: ['bodyExamples'],
      message: 'Give one example for each variable',
    });
  if (/^\{\{|\}\}$/.test(input.body))
    context.addIssue({
      code: 'custom',
      path: ['body'],
      message: 'The message cannot start or end with a variable',
    });
  if (input.buttons.filter(({ type }) => type === 'url').length > 2)
    context.addIssue({
      code: 'custom',
      path: ['buttons'],
      message: 'Use at most 2 link buttons',
    });
}

// Meta takes a JPEG or PNG header example up to 5 MB.
export const templateHeaderImageSchema = z.strictObject({
  contentType: z.enum(['image/jpeg', 'image/png']),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024),
});
export type TemplateHeaderImageUploadInput = z.infer<typeof templateHeaderImageSchema>;
export type TemplateHeaderImageUploadResponse = { fileId: string; uploadUrl: string };

const confirmedHeaderImageSchema = templateHeaderImageSchema.extend({ fileId: z.uuid() });

export const submitWhatsAppTemplateSchema = z
  .strictObject({
    name: z
      .string()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9_]+$/, 'Use lowercase letters, digits and underscores'),
    language: z.enum(whatsappTemplateLanguages),
    // The picture of an image header, uploaded first; Meta keeps it as the template's example.
    headerImage: confirmedHeaderImageSchema.optional(),
    ...templateContentShape,
  })
  .superRefine(checkTemplateContent);
export type SubmitWhatsAppTemplateInput = z.infer<typeof submitWhatsAppTemplateSchema>;

// A fix keeps the name and language Meta already knows.
export const fixWhatsAppTemplateSchema = z
  .strictObject(templateContentShape)
  .superRefine(checkTemplateContent);
export type FixWhatsAppTemplateInput = z.infer<typeof fixWhatsAppTemplateSchema>;

export const whatsappTemplateListQuerySchema = z.strictObject({
  status: z.enum(templateStatuses).optional(),
});
export type WhatsAppTemplateListQuery = z.infer<typeof whatsappTemplateListQuerySchema>;

export type WhatsAppTemplate = {
  id: string;
  name: string;
  language: string;
  category: MessageCategory;
  status: TemplateStatus;
  // Meta's reason in plain words; null unless the template was rejected.
  rejectionReason: string | null;
  qualityRating: WhatsAppQualityRating;
  headerText: string | null;
  // An image, video or document header made in Meta's own tools. Dakly shows it but cannot edit it.
  hasMediaHeader: boolean;
  // Set when the header is a picture, so a campaign asks for the image it sends.
  headerFormat: 'image' | 'video' | 'document' | null;
  body: string;
  bodyExamples: string[];
  footer: string | null;
  buttons: WhatsAppTemplateButton[];
  updatedAt: string;
};
