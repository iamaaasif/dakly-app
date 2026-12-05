import { z } from 'zod';

import { signUpCodeChannelSchema } from '@dakly/contracts/auth';

import { redisUrlSchema } from '../queue/redis-connection';
import { parseEncryptionConfiguration, type EncryptionConfiguration } from './encryption-config';
import { trustedProxiesSchema } from './trusted-proxies';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url(),
  REDIS_URL: redisUrlSchema,
  // Test runs set their own, so a local worker never takes their jobs. BullMQ's default otherwise.
  QUEUE_PREFIX: z.string().min(1).default('bull'),
  // Enable after every worker and the rollback image can consume outbox tag references.
  OUTBOX_CONTACT_TAG_REFERENCES: z.stringbool().default(false),
  // Drain full-envelope relays before enabling postback references and queue cleanup.
  OUTBOX_POSTBACK_REFERENCES: z.stringbool().default(false),
  EMAIL_DRIVER: z.enum(['smtp', 'sendgrid']).optional(),
  SIGNUP_CODE_CHANNEL: signUpCodeChannelSchema,
  EMAIL_FROM: z.email().optional(),
  SENDGRID_API_KEY: z.string().min(1).optional(),
  BKASH_BILLING_MODE: z.enum(['live', 'sandbox']).optional(),
  BKASH_BILLING_APP_KEY: z.string().min(1).optional(),
  BKASH_BILLING_APP_SECRET: z.string().min(1).optional(),
  BKASH_BILLING_USERNAME: z.string().min(1).optional(),
  BKASH_BILLING_PASSWORD: z.string().min(1).optional(),
  NAGAD_BILLING_MODE: z.enum(['live', 'sandbox', 'fake']).optional(),
  NAGAD_BILLING_MERCHANT_ID: z.string().min(1).optional(),
  NAGAD_BILLING_PRIVATE_KEY: z.string().min(1).optional(),
  NAGAD_BILLING_PUBLIC_KEY: z.string().min(1).optional(),
  GOOGLE_IDENTITY_DRIVER: z.enum(['fake', 'google']).optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  META_CHANNEL_DRIVER: z.enum(['fake', 'graph']).optional(),
  META_APP_ID: z.string().min(1).optional(),
  META_APP_SECRET: z.string().min(1).optional(),
  META_LOGIN_CONFIG_ID: z.string().min(1).optional(),
  META_WHATSAPP_CONFIG_ID: z.string().min(1).optional(),
  WHATSAPP_DIGEST_STORE_ID: z.uuid().optional(),
  WHATSAPP_DIGEST_CONNECTION_ID: z.uuid().optional(),
  WHATSAPP_DIGEST_TEMPLATE_ID: z.uuid().optional(),
  META_OAUTH_REDIRECT_URI: z.url().optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().min(1).optional(),
  // Continue with Facebook needs the email permission, which a Facebook Login for Business app
  // cannot grant. Set a separate consumer app here; unset, it uses META_APP_ID and META_APP_SECRET.
  FACEBOOK_IDENTITY_DRIVER: z.enum(['fake', 'facebook']).optional(),
  META_LOGIN_APP_ID: z.string().min(1).optional(),
  META_LOGIN_APP_SECRET: z.string().min(1).optional(),
  META_LOGIN_REDIRECT_URI: z.url().optional(),
  LLM_DRIVER: z.enum(['openai', 'fake']).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  AI_REPLY_MODEL: z.string().min(1).default('gpt-6-luna'),
  AI_FAST_MODEL: z.string().min(1).default('gpt-6-luna'),
  AI_VISION_MODEL: z.string().min(1).default('gpt-6-luna'),
  AI_HANDWRITING_MODEL: z.string().min(1).default('gpt-6.1-terra'),
  AI_WRITER_MODEL: z.string().min(1).default('gpt-6.1-terra'),
  AI_IMAGE_MODEL: z.string().min(1).default('gpt-image-1.5'),
  AI_TRANSCRIBE_MODEL: z.string().min(1).default('gpt-4o-transcribe'),
  AI_EMBEDDING_MODEL: z.string().min(1).default('text-embedding-3-large'),
  AI_MODEL_PRICES: z.string().default('{}'),
  AI_EVAL_STORE_ID: z.uuid().optional(),
  // Cloudflare Turnstile on the public order link. Both keys unset: fake check outside production, link closed in production.
  TURNSTILE_SITE_KEY: z.string().min(1).optional(),
  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),
  SMS_DRIVER: z.literal('mailpit').optional(),
  MAILPIT_SMTP_HOST: z.string().min(1).default('127.0.0.1'),
  MAILPIT_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(1025),
  MAILPIT_API_URL: z.url().default('http://127.0.0.1:8025'),
  CLAMD_SOCKET_PATH: z.string().startsWith('/').optional(),
  R2_ENDPOINT: z.url().optional(),
  R2_BUCKET: z.string().min(1).optional(),
  R2_ACCESS_KEY_ID: z.string().min(1).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
  SENTRY_DSN: z.url().optional(),
  // Per shop and Dhaka day. Unset means no ceiling alerts.
  AI_DAILY_STORE_COST_CEILING_MICRO_USD: z.coerce.number().int().positive().optional(),
  AI_DAILY_PLATFORM_BUDGET_MICRO_USD: z.coerce.number().int().positive().optional(),
  // Taka per US dollar until staff set a rate; AI cost is shown in taka from it.
  AI_USD_TO_BDT_RATE: z.coerce.number().positive().default(122),
  // Web push for staff browsers. Unset means no push is sent. Subject is a mailto: or https: URL.
  VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  VAPID_SUBJECT: z
    .string()
    .regex(/^(mailto:|https:\/\/)/)
    .optional(),
  SLACK_BOT_TOKEN: z.string().min(1).optional(),
  SLACK_CHANNEL_ID: z
    .string()
    .regex(/^[CG][A-Z0-9]+$/)
    .optional(),
  WEB_ORIGINS: z
    .string()
    .default('http://localhost:3000')
    .transform((value) => value.split(',').map((origin) => origin.trim()))
    .pipe(z.array(z.url().refine((value) => new URL(value).origin === value)).min(1)),
  ADMIN_ORIGIN: z
    .url()
    .refine((value) => new URL(value).origin === value)
    .default('http://localhost:3010'),
  CLOUDFLARE_ACCESS_ISSUER: z
    .url()
    .refine((value) => /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(value))
    .optional(),
  CLOUDFLARE_ACCESS_AUDIENCE: z.string().min(1).optional(),
  CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS: z.string().optional(),
  STAFF_SESSION_SIGNING_KEY: z
    .string()
    .regex(/^[A-Za-z0-9+/]{43}=$/)
    .optional(),
  // Signs website chat visitor tokens. Unset outside production uses a fixed local key.
  WEBSITE_VISITOR_SIGNING_KEY: z
    .string()
    .regex(/^[A-Za-z0-9+/]{43}=$/)
    .optional(),
  CODE_HASH_KEY: z
    .string()
    .refine((value) => {
      const key = Buffer.from(value, 'base64');
      return key.length >= 32 && key.toString('base64') === value;
    })
    .optional(),
  // A4: the short link domain is not bought yet, so local runs serve links from the API.
  SHORT_LINK_BASE_URL: z
    .url()
    .refine((value) => !value.endsWith('/'))
    .default('http://localhost:4000/l'),
  API_TRUSTED_PROXIES: trustedProxiesSchema,
  API_HOST: z.union([z.ipv4(), z.ipv6()]).default('0.0.0.0'),
  API_PORT: z.coerce.number().int().positive().default(4000),
});

type MetaChannelConfiguration =
  | { driver: 'fake'; redirectUri: string }
  | {
      driver: 'graph';
      appId: string;
      appSecret: string;
      loginConfigId: string;
      redirectUri: string;
      whatsappConfigId: string | undefined;
    };

export type Env = z.infer<typeof envSchema> & {
  encryption: EncryptionConfiguration | undefined;
  metaChannel: MetaChannelConfiguration | undefined;
};

let cachedEnv: Env | undefined;
let cachedStaffEnv: Env | undefined;

export function resetEnvForTests(): void {
  cachedEnv = undefined;
  cachedStaffEnv = undefined;
}

// Fails at startup, not at the first request, when a variable is missing.
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (source === process.env && cachedEnv) return cachedEnv;
  const env = parseEnv(source);
  if (source === process.env) cachedEnv = env;
  return env;
}

export function loadWorkerEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const env = loadEnv(source);
  if (!env.CODE_HASH_KEY) throw new Error('CODE_HASH_KEY is required to start the worker');
  return env;
}

function parseEnv(source: NodeJS.ProcessEnv): Env {
  const env = envSchema.parse(source);
  assertLlmEnv(env);
  if (env.NODE_ENV === 'production' && env.SMS_DRIVER === 'mailpit') {
    throw new Error('SMS_DRIVER=mailpit is not allowed in production');
  }
  assertIdentityEnv(env);
  if (Boolean(env.TURNSTILE_SITE_KEY) !== Boolean(env.TURNSTILE_SECRET_KEY))
    throw new Error('TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are set together');
  if (env.NODE_ENV === 'production' && env.CLOUDFLARE_ACCESS_DEVELOPMENT_JWKS)
    throw new Error('Development Access keys are not allowed in production');
  return {
    ...env,
    metaChannel: parseMetaChannel(env),
    encryption: parseEncryptionConfiguration(
      source.ENCRYPTION_CURRENT_KEY_VERSION,
      source.ENCRYPTION_MASTER_KEYS,
    ),
  };
}

function parseMetaChannel(env: z.infer<typeof envSchema>): MetaChannelConfiguration | undefined {
  const driver = env.META_CHANNEL_DRIVER;
  const redirectUri = env.META_OAUTH_REDIRECT_URI;
  if (driver === 'fake') {
    if (env.NODE_ENV === 'production')
      throw new Error('Fake Meta channel driver is not allowed in production');
    if (!redirectUri) throw new Error('Meta redirect URI is required');
    return { driver, redirectUri };
  }
  if (driver !== 'graph') return undefined;
  const {
    META_APP_ID: appId,
    META_APP_SECRET: appSecret,
    META_LOGIN_CONFIG_ID: loginConfigId,
  } = env;
  if (!appId || !appSecret || !loginConfigId || !redirectUri)
    throw new Error('Meta app id, secret, login configuration and redirect URI are required');
  if (new URL(redirectUri).protocol !== 'https:')
    throw new Error('Meta Graph requires an HTTPS redirect URI');
  return {
    driver,
    appId,
    appSecret,
    loginConfigId,
    redirectUri,
    whatsappConfigId: env.META_WHATSAPP_CONFIG_ID,
  };
}

function assertIdentityEnv(env: z.infer<typeof envSchema>): void {
  assertGoogleEnv(env);
  assertFacebookEnv(env);
}

function assertGoogleEnv(env: z.infer<typeof envSchema>): void {
  if (env.NODE_ENV === 'production' && env.GOOGLE_IDENTITY_DRIVER === 'fake')
    throw new Error('Fake Google identity is not allowed in production');
  if (env.GOOGLE_IDENTITY_DRIVER === 'google' && !env.GOOGLE_CLIENT_ID)
    throw new Error('GOOGLE_CLIENT_ID is required for Google identity');
}

function assertFacebookEnv(env: z.infer<typeof envSchema>): void {
  if (env.NODE_ENV === 'production' && env.FACEBOOK_IDENTITY_DRIVER === 'fake')
    throw new Error('Fake Facebook identity is not allowed in production');
  // A login app id with the channels app's secret would fail at Meta with a confusing error.
  if (Boolean(env.META_LOGIN_APP_ID) !== Boolean(env.META_LOGIN_APP_SECRET))
    throw new Error('Set META_LOGIN_APP_ID and META_LOGIN_APP_SECRET together');
  if (
    env.FACEBOOK_IDENTITY_DRIVER === 'facebook' &&
    !(
      (env.META_LOGIN_APP_ID ?? env.META_APP_ID) &&
      (env.META_LOGIN_APP_SECRET ?? env.META_APP_SECRET) &&
      env.META_LOGIN_REDIRECT_URI
    )
  )
    throw new Error('A Meta app id, secret and META_LOGIN_REDIRECT_URI are required');
}

function assertLlmEnv(env: z.infer<typeof envSchema>): void {
  if (env.NODE_ENV === 'production' && env.LLM_DRIVER === 'fake')
    throw new Error('LLM_DRIVER=fake is not allowed in production');
  if (env.LLM_DRIVER === 'openai' && !env.OPENAI_API_KEY)
    throw new Error('OPENAI_API_KEY is required for the OpenAI driver');
}

export function loadStaffEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (source === process.env && cachedStaffEnv) return cachedStaffEnv;
  const env = loadEnv(source);
  assertStaffEnv(env);
  if (source === process.env) cachedStaffEnv = env;
  return env;
}

function assertStaffEnv(env: Env): void {
  if (env.WEB_ORIGINS.includes(env.ADMIN_ORIGIN))
    throw new Error('Admin and shop origins must differ');

  if (env.NODE_ENV === 'production') {
    if (
      !env.CLOUDFLARE_ACCESS_ISSUER ||
      !env.CLOUDFLARE_ACCESS_AUDIENCE ||
      !env.STAFF_SESSION_SIGNING_KEY
    )
      throw new Error('Staff Access and session configuration is required in production');
    // Without it every sign-in and backup code fails at the first request instead of at startup.
    if (!env.CODE_HASH_KEY) throw new Error('CODE_HASH_KEY is required in production');
    if (!env.ADMIN_ORIGIN.startsWith('https://'))
      throw new Error('Admin origin must use HTTPS in production');
  }
}
