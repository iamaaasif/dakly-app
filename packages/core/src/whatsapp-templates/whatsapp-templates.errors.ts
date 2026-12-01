import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const WHATSAPP_TEMPLATE_ERRORS = {
  WHATSAPP_TEMPLATE_NOT_FOUND: { status: 404, message: 'Template not found' },
  WHATSAPP_TEMPLATE_NOT_EDITABLE: {
    status: 409,
    message: 'This template cannot be changed here. Change it in Meta Business Manager',
  },
  WHATSAPP_TEMPLATE_NOT_SENDABLE: {
    status: 422,
    message: 'Only an approved utility template can start a chat again',
  },
  WHATSAPP_TEMPLATE_VARIABLES_INVALID: {
    status: 422,
    message: 'Fill every variable of this template, with no line breaks',
  },
  WHATSAPP_TEMPLATE_NAME_TAKEN: {
    status: 409,
    message: 'A template with this name and language already exists',
  },
  WHATSAPP_TEMPLATE_HEADER_IMAGE_INVALID: {
    status: 422,
    message: 'The header picture did not upload. Choose a JPEG or PNG up to 5 MB and try again',
  },
  WHATSAPP_TEMPLATE_REFUSED: {
    status: 422,
    message: 'Meta did not accept this template. Check the message and try again',
  },
  WHATSAPP_TEMPLATES_UNAVAILABLE: {
    status: 503,
    message: 'WhatsApp templates are unavailable right now. Try again in a few minutes',
  },
} as const satisfies ErrorCatalog;

export function whatsappTemplateError(code: keyof typeof WHATSAPP_TEMPLATE_ERRORS) {
  return new AppError(code, WHATSAPP_TEMPLATE_ERRORS[code]);
}
