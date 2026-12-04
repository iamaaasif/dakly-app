import type { Env } from '../platform/config/env';

export function whatsappDigestConfig(env: Env) {
  const {
    WHATSAPP_DIGEST_STORE_ID: storeId,
    WHATSAPP_DIGEST_CONNECTION_ID: connectionId,
    WHATSAPP_DIGEST_TEMPLATE_ID: templateId,
  } = env;
  if (env.metaChannel && storeId && connectionId && templateId)
    return { storeId, connectionId, templateId };
}
