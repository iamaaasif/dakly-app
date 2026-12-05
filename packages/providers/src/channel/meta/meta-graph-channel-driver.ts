import { z } from 'zod';

import {
  MetaRequestError,
  type ChannelCredentials,
  type ChannelDriver,
  type CommentDriver,
  type MediaDownload,
  type MetaAuthorizationDriver,
  type MetaPage,
  type MetaTokenHealthDriver,
  type OutboundMessage,
  type PageOutboundMessage,
  type ProfileDriver,
  type WhatsAppNumber,
  type WhatsAppSignupDriver,
  type WhatsAppTemplateDriver,
} from '../channel-driver';
import { isWhatsAppMediaLookupUrl, resolveWhatsAppMediaUrl } from '../whatsapp/whatsapp-media';
import { sendWhatsAppMessage } from '../whatsapp/whatsapp-send';
import * as whatsAppTemplates from '../whatsapp/whatsapp-templates';
import { graphRequest } from './meta-graph-request';
import { failedMediaResult, isMetaMediaUrl, mediaType, readCapped } from './meta-media';
import { cardContent, imageContent, messageContent, messageKey } from './meta-message-content';

const login = 'https://www.facebook.com/v27.0/dialog/oauth';
const requestTimeoutMs = 5000;
const mediaTimeoutMs = 20_000;
const pageManagementTasks = ['MANAGE', 'PROFILE_PLUS_MANAGE', 'PROFILE_PLUS_FULL_CONTROL'];

const tokenLifetime = z.int().positive().nullish().catch(null);
const accessTokenSchema = z.object({ access_token: z.string().min(1), expires_in: tokenLifetime });
const profileSchema = z.object({
  first_name: z.string().optional(),
  last_name: z.string().optional(),
  name: z.string().optional(),
  username: z.string().optional(),
});
const accountsSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      tasks: z.array(z.string()).optional(),
      access_token: z.string().min(1).optional(),
      instagram_business_account: z
        .object({ id: z.string().min(1), username: z.string().min(1) })
        .nullish(),
    }),
  ),
  paging: z
    .object({
      next: z.string().optional(),
      cursors: z.object({ after: z.string().min(1).optional() }).optional(),
    })
    .optional(),
});

const whatsappNumbersSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      display_phone_number: z.string().min(1),
      verified_name: z.string().min(1),
      quality_rating: z.string().nullish(),
      messaging_limit_tier: z.string().nullish(),
    }),
  ),
});

type AccountPage = z.infer<typeof accountsSchema>['data'][number];

function selectablePage(page: AccountPage): MetaPage | undefined {
  if (!page.access_token || !page.tasks?.some((task) => pageManagementTasks.includes(task)))
    return undefined;
  const instagram = page.instagram_business_account;
  return {
    id: page.id,
    name: page.name,
    accessToken: page.access_token,
    instagram: instagram ? { id: instagram.id, name: instagram.username } : null,
  };
}

type MetaApp = {
  appId: string;
  appSecret: string;
  loginConfigId: string;
  redirectUri: string;
  // Embedded Signup is a separate login configuration; WhatsApp stays off without it.
  whatsappConfigId?: string;
};

export class MetaGraphChannelDriver
  implements
    MetaAuthorizationDriver,
    MetaTokenHealthDriver,
    WhatsAppSignupDriver,
    WhatsAppTemplateDriver,
    Pick<ChannelDriver, 'send' | 'downloadMedia' | 'showTyping'>,
    ProfileDriver,
    Omit<CommentDriver, 'parseComments'>
{
  constructor(private readonly app: MetaApp) {}

  authorizationUrl(state: string): string {
    const url = new URL(login);
    url.search = new URLSearchParams({
      client_id: this.app.appId,
      config_id: this.app.loginConfigId,
      redirect_uri: this.app.redirectUri,
      response_type: 'code',
      state,
    }).toString();
    return url.href;
  }

  async exchangeAuthorizationCode(code: string): Promise<string> {
    const app = { client_id: this.app.appId, client_secret: this.app.appSecret };
    const options = { signal: AbortSignal.timeout(requestTimeoutMs) };
    const short = await graphRequest(
      'oauth/access_token',
      { ...app, code, redirect_uri: this.app.redirectUri },
      accessTokenSchema,
      options,
    );
    const long = await graphRequest(
      'oauth/access_token',
      { ...app, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token },
      accessTokenSchema,
      options,
    );
    return long.access_token;
  }

  async listAccounts(userToken: string): Promise<MetaPage[]> {
    const pages: MetaPage[] = [];
    const cursors = new Set<string>();
    const options = { accessToken: userToken, signal: AbortSignal.timeout(requestTimeoutMs) };
    const params = { fields: 'id,name,tasks,access_token,instagram_business_account{id,username}' };
    let after: string | undefined;
    for (;;) {
      const response = await graphRequest(
        'me/accounts',
        { ...params, ...(after && { after }) },
        accountsSchema,
        options,
      );
      for (const page of response.data) {
        const account = selectablePage(page);
        if (account) pages.push(account);
      }
      if (!response.paging?.next) return pages;
      // Only reuse the cursor. A provider-supplied URL must never receive the user token.
      after = response.paging.cursors?.after;
      if (!after || cursors.has(after)) throw new MetaRequestError('invalid_response');
      cursors.add(after);
    }
  }

  async subscribePage(pageId: string, accessToken: string): Promise<void> {
    await graphRequest(
      `${encodeURIComponent(pageId)}/subscribed_apps`,
      {
        subscribed_fields:
          'messages,messaging_postbacks,feed,message_deliveries,message_reads,message_echoes',
      },
      z.object({ success: z.literal(true) }),
      { method: 'POST', signal: AbortSignal.timeout(requestTimeoutMs), accessToken },
    );
  }

  async unsubscribePage(pageId: string, accessToken: string): Promise<void> {
    await graphRequest(
      `${encodeURIComponent(pageId)}/subscribed_apps`,
      {},
      z.object({ success: z.literal(true) }),
      { method: 'DELETE', signal: AbortSignal.timeout(requestTimeoutMs), accessToken },
    );
  }

  signupConfiguration() {
    const configId = this.app.whatsappConfigId;
    return configId ? { appId: this.app.appId, configId } : null;
  }

  async exchangeSignupCode(code: string) {
    // The pop-up's code is bound to no redirect address, so none is sent.
    const result = await graphRequest(
      'oauth/access_token',
      { client_id: this.app.appId, client_secret: this.app.appSecret, code },
      accessTokenSchema,
      { signal: AbortSignal.timeout(requestTimeoutMs) },
    );
    return { accessToken: result.access_token, expiresInSeconds: result.expires_in ?? null };
  }

  async listNumbers(accessToken: string, wabaId: string): Promise<WhatsAppNumber[]> {
    const response = await graphRequest(
      `${encodeURIComponent(wabaId)}/phone_numbers`,
      {
        fields: 'id,display_phone_number,verified_name,quality_rating,messaging_limit_tier',
        limit: '100',
      },
      whatsappNumbersSchema,
      { accessToken, signal: AbortSignal.timeout(requestTimeoutMs) },
    );
    return response.data.map((number) => ({
      id: number.id,
      displayPhoneNumber: number.display_phone_number,
      verifiedName: number.verified_name,
      qualityRating: number.quality_rating ?? null,
      messagingTier: number.messaging_limit_tier ?? null,
    }));
  }

  listTemplates = whatsAppTemplates.listWhatsAppTemplates;
  submitTemplate = whatsAppTemplates.submitWhatsAppTemplate;
  editTemplate = whatsAppTemplates.editWhatsAppTemplate;
  uploadTemplateExample: WhatsAppTemplateDriver['uploadTemplateExample'] = (token, file) =>
    whatsAppTemplates.uploadWhatsAppTemplateExample(this.app.appId, token, file);

  async subscribeBusinessAccount(accessToken: string, wabaId: string): Promise<void> {
    await graphRequest(
      `${encodeURIComponent(wabaId)}/subscribed_apps`,
      {},
      z.object({ success: z.literal(true) }),
      { method: 'POST', signal: AbortSignal.timeout(requestTimeoutMs), accessToken },
    );
  }

  async registerNumber(accessToken: string, phoneNumberId: string, pin: string): Promise<void> {
    await graphRequest(
      `${encodeURIComponent(phoneNumberId)}/register`,
      {},
      z.object({ success: z.literal(true) }),
      {
        method: 'POST',
        signal: AbortSignal.timeout(requestTimeoutMs),
        accessToken,
        body: JSON.stringify({ messaging_product: 'whatsapp', pin }),
      },
    );
  }

  async isTokenValid(accessToken: string): Promise<boolean> {
    const result = await graphRequest(
      'debug_token',
      { input_token: accessToken },
      z.object({ data: z.object({ is_valid: z.boolean() }) }),
      {
        accessToken: `${this.app.appId}|${this.app.appSecret}`,
        signal: AbortSignal.timeout(requestTimeoutMs),
      },
    );
    return result.data.is_valid;
  }

  async send(credentials: ChannelCredentials, message: OutboundMessage) {
    if (message.channel === 'whatsapp') return sendWhatsAppMessage(credentials, message);
    // Messenger cannot put an image and a text with buttons in one message, so the image goes
    // first. Only the text message carries the operation key, so one send echoes one key.
    // A refused image does not stop the text, but an uncertain one does: it may have gone out.
    // Meta can refuse a template (for example a photo it cannot fetch). The same facts then go out
    // as plain text, with the photo first, so the customer is not left without an answer.
    if (message.card) {
      try {
        return await this.post(credentials, message, cardContent(message, message.card));
      } catch (error) {
        if (!(error instanceof MetaRequestError) || error.code !== 'rejected') throw error;
      }
    }
    const { imageUrl } = message;
    // A photo sent on its own carries the operation key itself, and a refusal is the send's failure.
    if (imageUrl && !message.text)
      return this.post(credentials, message, imageContent(imageUrl, messageKey(message)));
    const imageRejected = imageUrl
      ? await this.isImageRejected(credentials, message, imageUrl)
      : false;
    const sent = await this.post(credentials, message, messageContent(message));
    return imageRejected ? { ...sent, imageRejected: true as const } : sent;
  }

  private async isImageRejected(
    credentials: ChannelCredentials,
    message: PageOutboundMessage,
    imageUrl: string,
  ) {
    try {
      await this.post(credentials, message, imageContent(imageUrl));
      return false;
    } catch (error) {
      if (!(error instanceof MetaRequestError) || error.code !== 'rejected') throw error;
      return true;
    }
  }

  private async post(
    { accountExternalId, accessToken }: ChannelCredentials,
    message: PageOutboundMessage,
    content: Record<string, unknown>,
  ) {
    const messenger = message.channel === 'messenger';
    const delivery = message.humanAgent
      ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' }
      : messenger && { messaging_type: 'RESPONSE' };
    const body = JSON.stringify({
      recipient: { id: message.externalConversationId },
      message: content,
      ...delivery,
    });
    const endpoint = messenger ? encodeURIComponent(accountExternalId) : 'me';
    const response = await graphRequest(
      `${endpoint}/messages`,
      {},
      z.object({ message_id: z.string().min(1) }),
      { method: 'POST', accessToken, signal: AbortSignal.timeout(requestTimeoutMs), body },
    );
    return { externalMessageId: response.message_id };
  }

  async showTyping(
    { accountExternalId, accessToken }: ChannelCredentials,
    { channel, recipientExternalId }: Parameters<ChannelDriver['showTyping']>[1],
  ) {
    const endpoint = channel === 'messenger' ? encodeURIComponent(accountExternalId) : 'me';
    await graphRequest(`${endpoint}/messages`, {}, z.object({ recipient_id: z.string().min(1) }), {
      method: 'POST',
      accessToken,
      signal: AbortSignal.timeout(requestTimeoutMs),
      body: JSON.stringify({ recipient: { id: recipientExternalId }, sender_action: 'typing_on' }),
    });
  }

  async replyToComment(
    { accessToken }: ChannelCredentials,
    comment: Parameters<CommentDriver['replyToComment']>[1],
  ) {
    const edge = comment.channel === 'messenger' ? 'comments' : 'replies';
    const response = await graphRequest(
      `${encodeURIComponent(comment.externalCommentId)}/${edge}`,
      {},
      z.object({ id: z.string().min(1) }),
      {
        method: 'POST',
        accessToken,
        signal: AbortSignal.timeout(requestTimeoutMs),
        body: JSON.stringify({ message: comment.text }),
      },
    );
    return { externalReplyId: response.id };
  }

  async sendPrivateReply(
    { accessToken, accountExternalId }: ChannelCredentials,
    comment: Parameters<CommentDriver['sendPrivateReply']>[1],
  ) {
    const endpoint = comment.channel === 'messenger' ? encodeURIComponent(accountExternalId) : 'me';
    const response = await graphRequest(
      `${endpoint}/messages`,
      {},
      z.object({ message_id: z.string().min(1), recipient_id: z.string().min(1) }),
      {
        method: 'POST',
        accessToken,
        signal: AbortSignal.timeout(requestTimeoutMs),
        body: JSON.stringify({
          recipient: { comment_id: comment.externalCommentId },
          message: { text: comment.text },
        }),
      },
    );
    return { externalMessageId: response.message_id, recipientExternalId: response.recipient_id };
  }

  async setCommentHidden(
    { accessToken }: ChannelCredentials,
    comment: Parameters<CommentDriver['setCommentHidden']>[1],
  ) {
    const flag = comment.channel === 'messenger' ? 'is_hidden' : 'hide';
    await graphRequest(
      encodeURIComponent(comment.externalCommentId),
      {},
      z.object({ success: z.literal(true) }),
      {
        method: 'POST',
        accessToken,
        signal: AbortSignal.timeout(requestTimeoutMs),
        body: JSON.stringify({ [flag]: comment.hidden }),
      },
    );
  }

  async fetchProfile(accessToken: string, target: Parameters<ProfileDriver['fetchProfile']>[1]) {
    // Messenger returns first and last name; Instagram returns a name and a username.
    const fields = target.channel === 'messenger' ? 'first_name,last_name' : 'name,username';
    try {
      const profile = await graphRequest(
        encodeURIComponent(target.externalId),
        { fields },
        profileSchema,
        { accessToken, signal: AbortSignal.timeout(requestTimeoutMs) },
      );
      const fullName = [profile.first_name, profile.last_name].filter(Boolean).join(' ');
      return { name: fullName || profile.name || profile.username || null };
    } catch (error) {
      if (error instanceof MetaRequestError && error.code === 'auth_error') return null;
      throw error;
    }
  }

  async downloadMedia(
    accessToken: string,
    sourceUrl: string,
    maxBytes: number,
  ): Promise<MediaDownload> {
    const url = isWhatsAppMediaLookupUrl(sourceUrl)
      ? await resolveWhatsAppMediaUrl(accessToken, sourceUrl)
      : sourceUrl;
    if (!isMetaMediaUrl(url)) throw new MetaRequestError('rejected');
    let response: Response;
    try {
      response = await fetch(url, {
        signal: AbortSignal.timeout(mediaTimeoutMs),
        redirect: 'manual',
        headers: { authorization: `Bearer ${accessToken}` },
      });
    } catch {
      throw new MetaRequestError('unavailable');
    }
    const failure = failedMediaResult(response, url);
    if (failure) return failure;
    const declared = Number(response.headers.get('content-length'));
    if (declared > maxBytes) return { kind: 'too_large' };
    const bytes = await readCapped(response, maxBytes);
    if (!bytes) return { kind: 'too_large' };
    return { kind: 'downloaded', bytes, contentType: mediaType(response) };
  }
}
