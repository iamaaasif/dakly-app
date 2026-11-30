import { AppError, type ErrorCatalog } from '../platform/errors/app-error';

const WHATSAPP_TEMPLATE_ERRORS = {
  WHATSAPP_TEMPLATE_NAME_TAKEN: {
    status: 409,
    message: 'A template with this name and language already exists',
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
