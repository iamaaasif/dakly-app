import { Inject, Injectable } from '@nestjs/common';

import type { WebsiteChatSession, WebsiteChatSessionInput } from '@dakly/contracts/website-chat';
import type { BotCheckDriver } from '@dakly/providers/bot-check/bot-check-driver';

import { RateLimiter } from '../platform/cache/rate-limiter';
import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { AppError } from '../platform/errors/app-error';
import { WebsiteChannelService } from '../website-channel/website-channel.service';
import { isAllowedOrigin } from './allowed-origin';
import { VisitorTokens } from './visitor-tokens';
import { WEBSITE_BOT_CHECK_DRIVER } from './website-chat-provider';
import { WEBSITE_CHAT_ERRORS } from './website-chat.errors';

// A shop office or a school shares one address, so this is generous; it stops a script that opens
// thousands of visitors, not a busy site.
const SESSIONS_PER_IP_PER_10_MINUTES = 60;

function chatError(code: keyof typeof WEBSITE_CHAT_ERRORS) {
  return new AppError(code, WEBSITE_CHAT_ERRORS[code]);
}

@Injectable()
export class WebsiteChatService {
  constructor(
    @Inject(WebsiteChannelService) private readonly channels: WebsiteChannelService,
    @Inject(VisitorTokens) private readonly tokens: VisitorTokens,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(WEBSITE_BOT_CHECK_DRIVER) private readonly botCheck: BotCheckDriver | null,
  ) {}

  // The store is found from the site key alone. A visitor token from an earlier visit is kept
  // only when it belongs to the same shop's website chat.
  async startSession(
    input: WebsiteChatSessionInput,
    origin: string | undefined,
    ip: string,
  ): Promise<WebsiteChatSession> {
    if (
      !(
        await this.limiter.consume(
          `website-chat:session:${ip}`,
          SESSIONS_PER_IP_PER_10_MINUTES,
          600,
        )
      ).allowed
    )
      throw chatError('WEBSITE_CHAT_RATE_LIMITED');
    const site = await this.channels.resolveSiteKey(input.siteKey);
    if (!site) throw chatError('WEBSITE_CHAT_NOT_FOUND');
    if (!isAllowedOrigin(origin, site.allowedDomains))
      throw chatError('WEBSITE_CHAT_ORIGIN_NOT_ALLOWED');
    const now = this.clock.now();
    const earlier = input.visitorToken
      ? await this.tokens.verify(input.visitorToken, now)
      : undefined;
    const returning =
      earlier?.storeId === site.storeId && earlier.channelConnectionId === site.channelConnectionId;
    const { token, expiresAt } = await this.tokens.issue(
      {
        visitorId: returning ? earlier.visitorId : newId(),
        storeId: site.storeId,
        channelConnectionId: site.channelConnectionId,
      },
      now,
    );
    return {
      visitorToken: token,
      expiresAt: expiresAt.toISOString(),
      botCheckSiteKey: this.botCheck?.siteKey ?? null,
      widget: site.widget,
    };
  }
}
