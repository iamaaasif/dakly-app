import type { BotCheckDriver } from '@dakly/providers/bot-check/bot-check-driver';
import { FakeBotCheckDriver } from '@dakly/providers/bot-check/fake-bot-check-driver';
import { TurnstileDriver } from '@dakly/providers/bot-check/turnstile-driver';

import { loadEnv, type Env } from '../platform/config/env';

export const WEBSITE_BOT_CHECK_DRIVER = Symbol('WEBSITE_BOT_CHECK_DRIVER');

// Without keys, production has no bot check, so visitors cannot send a first message.
export function createWebsiteBotCheckDriver(env: Env = loadEnv()): BotCheckDriver | null {
  if (env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY)
    return new TurnstileDriver(env.TURNSTILE_SITE_KEY, env.TURNSTILE_SECRET_KEY);
  return env.NODE_ENV === 'production' ? null : new FakeBotCheckDriver();
}
