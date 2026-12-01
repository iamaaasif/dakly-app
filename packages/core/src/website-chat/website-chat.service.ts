import { Inject, Injectable } from '@nestjs/common';

import {
  VISITOR_REPLAY_LIMIT,
  type VisitorServerFrame,
  type WebsiteChatCallbackInput,
  type WebsiteChatIdentifyInput,
  type WebsiteChatPhoneInput,
  type WebsiteChatPollInput,
  type WebsiteChatUpload,
  type WebsiteChatUploadInput,
  type WebsiteChatPollResponse,
  type WebsiteChatHistory,
  WebsiteChatHistoryQuery,
  WebsiteChatSendInput,
  WebsiteChatSession,
  WebsiteChatSessionInput,
} from '@dakly/contracts/website-chat';
import type { BotCheckDriver } from '@dakly/providers/bot-check/bot-check-driver';

import { WebsiteVisitorHistoryService } from '../messaging/website-visitor-history.service';
import { WebsiteVisitorMessagingService } from '../messaging/website-visitor-messaging.service';
import { RateLimiter } from '../platform/cache/rate-limiter';
import { ValkeyClient } from '../platform/cache/valkey-client';
import { Clock } from '../platform/clock';
import { newId } from '../platform/database/new-id';
import { VisitorStreamService, type VisitorSignal } from '../visitor-stream/visitor-stream.service';
import { WebsiteChannelService } from '../website-channel/website-channel.service';
import { isAllowedOrigin } from './allowed-origin';
import { VisitorTokens, type VisitorIdentity } from './visitor-tokens';
import { WEBSITE_BOT_CHECK_DRIVER } from './website-chat-provider';
import { chatError } from './website-chat.errors';
import { WebsiteVisitorUploadsService } from './website-visitor-uploads.service';

// A shop office or a school shares one address, so this is generous; it stops a script that opens
// thousands of visitors, not a busy site.
const SESSIONS_PER_IP_PER_10_MINUTES = 60;

// A visitor who passed the bot check is not asked again for a month.
const BOT_CHECK_VALID_SECONDS = 30 * 24 * 60 * 60;
// Normal chats are never challenged. A visitor who goes past one of these soft limits has to pass
// the bot check before the next message; the hard limits below still refuse a flood outright.
const SOFT_MESSAGES_PER_VISITOR_PER_10_SECONDS = 5;
const SOFT_MESSAGES_PER_IP_PER_MINUTE = 40;
const SOFT_MESSAGES_PER_CHANNEL_PER_MINUTE = 300;
const MESSAGES_PER_VISITOR_PER_MINUTE = 20;
const MESSAGES_PER_IP_PER_MINUTE = 120;
// A flood from many addresses against one shop.
const MESSAGES_PER_STORE_PER_MINUTE = 600;
// Inside Cloudflare's 100 second limit, like the staff poll.
const POLL_HOLD_MS = 25_000;

const CALLBACK_LABEL = { en: 'Call-back request', bn: 'কল ব্যাকের অনুরোধ' } as const;

function callbackMessage({ language, phone, note }: WebsiteChatCallbackInput) {
  const first = `${CALLBACK_LABEL[language]}: ${phone}`;
  return note ? `${first}\n${note}` : first;
}

@Injectable()
export class WebsiteChatService {
  constructor(
    @Inject(WebsiteChannelService) private readonly channels: WebsiteChannelService,
    @Inject(VisitorTokens) private readonly tokens: VisitorTokens,
    @Inject(RateLimiter) private readonly limiter: RateLimiter,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(WebsiteVisitorMessagingService)
    private readonly messaging: WebsiteVisitorMessagingService,
    @Inject(WebsiteVisitorHistoryService) private readonly history: WebsiteVisitorHistoryService,
    @Inject(ValkeyClient) private readonly valkey: ValkeyClient,
    @Inject(VisitorStreamService) private readonly stream: VisitorStreamService,
    @Inject(WebsiteVisitorUploadsService) private readonly uploads: WebsiteVisitorUploadsService,
    @Inject(WEBSITE_BOT_CHECK_DRIVER) private readonly botCheck: BotCheckDriver | null,
  ) {}

  // The store is found from the site key alone. A visitor token from an earlier visit is kept
  // only when it belongs to the same shop's website chat.
  async startSession(
    input: WebsiteChatSessionInput,
    origin: string | undefined,
    ip: string,
  ): Promise<WebsiteChatSession> {
    await this.limit(`website-chat:session:${ip}`, SESSIONS_PER_IP_PER_10_MINUTES, 600);
    const site = await this.channels.resolveSiteKey(input.siteKey);
    if (!site) throw chatError('WEBSITE_CHAT_NOT_FOUND');
    if (!isAllowedOrigin(origin, site.allowedDomains))
      throw chatError('WEBSITE_CHAT_ORIGIN_NOT_ALLOWED');
    await this.channels.recordWidgetSeen(site.storeId, site.channelConnectionId);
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
      botCheckSiteKey: this.botCheckSiteKey(),
      widget: site.widget,
      isAiLive: site.isAiLive,
    };
  }

  botCheckSiteKey(): string | null {
    return this.botCheck?.siteKey ?? null;
  }

  async sendMessage(
    token: string | undefined,
    origin: string | undefined,
    input: WebsiteChatSendInput,
    ip: string,
  ): Promise<{ stored: boolean }> {
    const { identity } = await this.authenticate(token, origin);
    const { visitorId, storeId, channelConnectionId } = identity;
    await this.admitMessage(identity, input.botCheckToken, ip);
    const photos = await this.uploads.claim(identity, input.uploadIds);
    const outcome = await this.messaging.receive(
      storeId,
      {
        channelConnectionId,
        visitorId,
        clientMessageId: input.clientMessageId,
        text: input.text,
        photos,
        pageUrl: input.pageUrl,
      },
      this.clock.now(),
    );
    return { stored: outcome === 'stored' };
  }

  // Same limits and bot check as a message, because it is one: the visitor's request is stored in
  // the chat for staff to see.
  async requestCallback(
    token: string | undefined,
    origin: string | undefined,
    input: WebsiteChatCallbackInput,
    ip: string,
  ): Promise<{ stored: boolean }> {
    const { identity } = await this.authenticate(token, origin);
    await this.admitMessage(identity, input.botCheckToken, ip);
    const { storeId, channelConnectionId, visitorId } = identity;
    const outcome = await this.messaging.receive(
      storeId,
      {
        channelConnectionId,
        visitorId,
        clientMessageId: input.clientMessageId,
        text: callbackMessage(input),
        photos: [],
        pageUrl: input.pageUrl,
      },
      this.clock.now(),
    );
    // The profile exists once the message is stored, so the number can go to it.
    await this.messaging.savePhone(storeId, { channelConnectionId, visitorId, phone: input.phone });
    return { stored: outcome === 'stored' };
  }

  async savePhone(
    token: string | undefined,
    origin: string | undefined,
    input: WebsiteChatPhoneInput,
    ip: string,
  ): Promise<void> {
    const { identity } = await this.authenticate(token, origin);
    await this.limit(`website-chat:phone-ip:${ip}`, 20, 3600);
    await this.limit(`website-chat:phone:${identity.visitorId}`, 5, 3600);
    await this.messaging.savePhone(identity.storeId, { ...identity, phone: input.phone });
  }

  async saveVisitorDetails(
    token: string | undefined,
    origin: string | undefined,
    input: WebsiteChatIdentifyInput,
    ip: string,
  ): Promise<void> {
    const { identity } = await this.authenticate(token, origin);
    await this.limit(`website-chat:identify-ip:${ip}`, 60, 3600);
    await this.limit(`website-chat:identify:${identity.visitorId}`, 10, 3600);
    await this.messaging.saveDetails(identity.storeId, { ...identity, ...input });
  }

  async startUpload(
    token: string | undefined,
    origin: string | undefined,
    input: WebsiteChatUploadInput,
    ip: string,
  ): Promise<WebsiteChatUpload> {
    const { identity } = await this.authenticate(token, origin);
    await this.limit(`website-chat:upload-ip:${ip}`, 60, 3600);
    if (input.botCheckToken) await this.passBotCheck(identity.visitorId, input.botCheckToken, ip);
    return this.uploads.presign(identity, {
      contentType: input.contentType,
      sizeBytes: input.sizeBytes,
    });
  }

  async messages(
    token: string | undefined,
    origin: string | undefined,
    query: WebsiteChatHistoryQuery,
    ip: string,
  ): Promise<WebsiteChatHistory> {
    const { identity } = await this.authenticate(token, origin);
    await this.limit(`website-chat:history:${identity.visitorId}`, 120, 60);
    await this.limit(`website-chat:history-ip:${ip}`, 600, 60);
    return {
      messages: await this.history.list(identity.storeId, {
        channelConnectionId: identity.channelConnectionId,
        visitorId: identity.visitorId,
        after: query.after,
        limit: query.limit,
      }),
    };
  }

  // The same checks as every visitor call, for the socket upgrade, which has no body to rate limit.
  async identify(token: string | undefined, origin: string | undefined): Promise<VisitorIdentity> {
    return (await this.authenticate(token, origin)).identity;
  }

  // For the socket's periodic check: a removed domain or channel ends open sockets, not only
  // new calls.
  async isOriginAllowed(storeId: string, channelConnectionId: string, origin: string) {
    const site = await this.channels.resolveConnection(storeId, channelConnectionId);
    return site !== null && isAllowedOrigin(origin, site.allowedDomains);
  }

  // The chat after a message id, as frames, up to the replay limit.
  async messageFrames(identity: VisitorIdentity, after?: string): Promise<VisitorServerFrame[]> {
    const messages = await this.history.list(identity.storeId, {
      channelConnectionId: identity.channelConnectionId,
      visitorId: identity.visitorId,
      after,
      limit: VISITOR_REPLAY_LIMIT,
    });
    return messages.map((data) => ({ type: 'message', id: data.id, data }));
  }

  // The long-poll fallback for networks that block WebSockets. Nothing is kept between requests:
  // the widget names the last message it has. The wait starts before the first read, so a reply
  // saved in between is not missed.
  async poll(
    token: string | undefined,
    origin: string | undefined,
    input: WebsiteChatPollInput,
    ip: string,
  ): Promise<WebsiteChatPollResponse> {
    const { identity } = await this.authenticate(token, origin);
    await this.limit(`website-chat:poll:${identity.visitorId}`, 120, 60);
    await this.limit(`website-chat:poll-ip:${ip}`, 600, 60);
    const signal = await this.waitForSignal(identity);
    try {
      const frames = await this.messageFrames(identity, input.lastId);
      if (frames.length) return { frames };
      const first = await signal.next;
      if (first?.kind === 'typing')
        return { frames: [{ type: 'typing', data: { isTyping: first.isTyping } }] };
      if (first?.kind === 'seen')
        return { frames: [{ type: 'seen', data: { seenAt: first.seenAt } }] };
      return { frames: first ? await this.messageFrames(identity, input.lastId) : [] };
    } finally {
      signal.stop();
    }
  }

  // Resolves once the subscription is confirmed, so a signal published after this returns is seen.
  private async waitForSignal({ storeId, visitorId }: VisitorIdentity) {
    let answer!: (signal?: VisitorSignal) => void;
    const next = new Promise<VisitorSignal | undefined>((resolve) => (answer = resolve));
    const timer = setTimeout(() => answer(), POLL_HOLD_MS);
    let stopListening = () => {};
    try {
      stopListening = await this.stream.listen(storeId, visitorId, answer);
    } catch {
      // Without the subscription this poll still answers from the saved chat, after the hold.
      // Answering at once would send the widget into a tight poll loop.
    }
    return {
      next,
      stop: () => {
        clearTimeout(timer);
        stopListening();
      },
    };
  }

  // The store comes from the signed token. The connection must still exist and the page's origin
  // must still be allowed, so removing a domain or the channel takes effect on the next call.
  private async authenticate(
    token: string | undefined,
    origin: string | undefined,
  ): Promise<{ identity: VisitorIdentity }> {
    const identity = token ? await this.tokens.verify(token, this.clock.now()) : undefined;
    if (!identity) throw chatError('WEBSITE_CHAT_TOKEN_INVALID');
    const site = await this.channels.resolveConnection(
      identity.storeId,
      identity.channelConnectionId,
    );
    if (!site) throw chatError('WEBSITE_CHAT_NOT_FOUND');
    if (!isAllowedOrigin(origin, site.allowedDomains))
      throw chatError('WEBSITE_CHAT_ORIGIN_NOT_ALLOWED');
    return { identity };
  }

  private async admitMessage(
    identity: VisitorIdentity,
    botCheckToken: string | undefined,
    ip: string,
  ) {
    const { visitorId, storeId } = identity;
    await this.limit(`website-chat:ip:${ip}`, MESSAGES_PER_IP_PER_MINUTE, 60);
    await this.limit(`website-chat:visitor:${visitorId}`, MESSAGES_PER_VISITOR_PER_MINUTE, 60);
    await this.limit(`website-chat:store:${storeId}`, MESSAGES_PER_STORE_PER_MINUTE, 60);
    await this.requireBotCheckWhenRisky(identity, botCheckToken, ip);
  }

  // The soft limits are counted for every unverified message, so a script cannot stay under them
  // by alternating visitors, addresses or shops.
  private async requireBotCheckWhenRisky(
    { visitorId, channelConnectionId }: VisitorIdentity,
    botCheckToken: string | undefined,
    ip: string,
  ) {
    const key = `website-chat:verified:${visitorId}`;
    if (await this.valkey.connection.exists(key)) return;
    const within = await Promise.all([
      this.isWithin(
        `website-chat:soft-visitor:${visitorId}`,
        SOFT_MESSAGES_PER_VISITOR_PER_10_SECONDS,
        10,
      ),
      this.isWithin(`website-chat:soft-ip:${ip}`, SOFT_MESSAGES_PER_IP_PER_MINUTE, 60),
      this.isWithin(
        `website-chat:soft-channel:${channelConnectionId}`,
        SOFT_MESSAGES_PER_CHANNEL_PER_MINUTE,
        60,
      ),
    ]);
    if (within.every(Boolean)) return;
    // Without a bot check provider there is no way to clear the visitor, so slow them down instead.
    if (!this.botCheck) throw chatError('WEBSITE_CHAT_RATE_LIMITED');
    await this.passBotCheck(visitorId, botCheckToken, ip);
  }

  private async passBotCheck(visitorId: string, botCheckToken: string | undefined, ip: string) {
    if (!this.botCheck || !botCheckToken || !(await this.botCheck.verify(botCheckToken, ip)))
      throw chatError('WEBSITE_CHAT_BOT_CHECK_FAILED');
    await this.valkey.connection.set(
      `website-chat:verified:${visitorId}`,
      '1',
      'EX',
      BOT_CHECK_VALID_SECONDS,
    );
  }

  private async isWithin(key: string, limit: number, windowSeconds: number) {
    return (await this.limiter.consume(key, limit, windowSeconds)).allowed;
  }

  private async limit(key: string, limit: number, windowSeconds: number) {
    if (!(await this.limiter.consume(key, limit, windowSeconds)).allowed)
      throw chatError('WEBSITE_CHAT_RATE_LIMITED');
  }
}
