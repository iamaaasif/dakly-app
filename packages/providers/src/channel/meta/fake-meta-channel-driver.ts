import { createHash } from 'node:crypto';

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
  type ProfileDriver,
  type WhatsAppNumber,
  type WhatsAppSignupDriver,
  type WhatsAppSignupToken,
  type WhatsAppTemplate,
  type WhatsAppTemplateContent,
  type WhatsAppTemplateDriver,
} from '../channel-driver';

const authorizationCode = 'dakly-local-meta-code';
const userToken = 'fake-meta-user-credential';
const pages: MetaPage[] = [
  {
    id: '1001001',
    name: 'রিনার দোকান',
    accessToken: 'fake-rina-page-credential',
    instagram: { id: '1002001', name: 'rinas_shop' },
  },
  {
    id: '1001002',
    name: 'করিমের দোকান',
    accessToken: 'fake-karim-page-credential',
    instagram: null,
  },
];

export const fakeWhatsAppSignupCode = 'dakly-local-whatsapp-code';
const businessToken = 'fake-whatsapp-business-credential';
export const fakeWhatsAppAccountId = '2001001';
export const fakeWhatsAppNumber: WhatsAppNumber = {
  id: '2002001',
  displayPhoneNumber: '+880 1700-000000',
  verifiedName: 'রিনার দোকান',
  qualityRating: 'GREEN',
  messagingTier: 'TIER_1K',
};

function reviewPending(template: WhatsAppTemplate): WhatsAppTemplate {
  if (template.status !== 'pending') return template;
  if (template.name.startsWith('reject_'))
    return { ...template, status: 'rejected', rejectionReason: 'INVALID_FORMAT' };
  return { ...template, status: 'approved' };
}

function fingerprint(...parts: string[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 24);
}

export class FakeMetaChannelDriver
  implements
    MetaAuthorizationDriver,
    MetaTokenHealthDriver,
    WhatsAppSignupDriver,
    WhatsAppTemplateDriver,
    Pick<ChannelDriver, 'send' | 'downloadMedia' | 'showTyping'>,
    ProfileDriver,
    Omit<CommentDriver, 'parseComments'>
{
  constructor(private readonly redirectUri: string) {}

  private readonly templates = new Map<string, WhatsAppTemplate[]>();

  // A template Meta has not reviewed yet is approved on the next read, so local runs show both
  // states. A name that starts with reject_ shows the rejected state with a reason.
  async listTemplates(accessToken: string, wabaId: string): Promise<WhatsAppTemplate[]> {
    if (accessToken !== businessToken) throw new MetaRequestError('auth_error');
    const templates = this.templates.get(wabaId) ?? [];
    const reviewed = templates.map((template) => reviewPending(template));
    this.templates.set(wabaId, reviewed);
    return structuredClone(reviewed);
  }

  async submitTemplate(
    accessToken: string,
    wabaId: string,
    template: WhatsAppTemplateContent & { name: string; headerHandle?: string },
  ) {
    if (accessToken !== businessToken) throw new MetaRequestError('auth_error');
    const existing = this.templates.get(wabaId) ?? [];
    if (
      existing.some(
        ({ name, language }) => name === template.name && language === template.language,
      )
    )
      throw new MetaRequestError('rejected', { code: 100, subcode: 2388024 });
    const externalId = `fake-template-${existing.length + 1}`;
    const { headerHandle, ...content } = template;
    this.templates.set(wabaId, [
      ...existing,
      {
        ...content,
        externalId,
        status: 'pending',
        rejectionReason: null,
        qualityRating: 'unknown',
        headerText: null,
        hasMediaHeader: headerHandle !== undefined,
        headerFormat: headerHandle === undefined ? null : 'image',
      },
    ]);
    return { externalId, status: 'pending' as const };
  }

  async uploadTemplateExample(accessToken: string) {
    if (accessToken !== businessToken) throw new MetaRequestError('auth_error');
    return `4::fake-header-handle`;
  }

  async editTemplate(
    accessToken: string,
    externalId: string,
    template: Pick<
      WhatsAppTemplateContent,
      'category' | 'body' | 'bodyExamples' | 'footer' | 'buttons'
    >,
  ): Promise<void> {
    if (accessToken !== businessToken) throw new MetaRequestError('auth_error');
    for (const [wabaId, templates] of this.templates)
      this.templates.set(
        wabaId,
        templates.map((existing) =>
          existing.externalId === externalId
            ? { ...existing, ...template, status: 'pending', rejectionReason: null }
            : existing,
        ),
      );
  }

  signupConfiguration() {
    return { appId: 'fake-app', configId: 'fake-whatsapp-config' };
  }

  async exchangeSignupCode(code: string): Promise<WhatsAppSignupToken> {
    if (code !== fakeWhatsAppSignupCode) throw new MetaRequestError('auth_error');
    return { accessToken: businessToken, expiresInSeconds: null };
  }

  async listNumbers(accessToken: string, wabaId: string): Promise<WhatsAppNumber[]> {
    if (accessToken !== businessToken) throw new MetaRequestError('auth_error');
    return wabaId === fakeWhatsAppAccountId ? [fakeWhatsAppNumber] : [];
  }

  async subscribeBusinessAccount(accessToken: string): Promise<void> {
    if (accessToken !== businessToken) throw new MetaRequestError('auth_error');
  }

  async registerNumber(accessToken: string): Promise<void> {
    if (accessToken !== businessToken) throw new MetaRequestError('auth_error');
  }

  authorizationUrl(state: string): string {
    const url = new URL(this.redirectUri);
    url.searchParams.set('state', state);
    url.searchParams.set('code', authorizationCode);
    return url.href;
  }

  async exchangeAuthorizationCode(code: string): Promise<string> {
    if (code !== authorizationCode) throw new MetaRequestError('auth_error');
    return userToken;
  }

  async listAccounts(credential: string): Promise<MetaPage[]> {
    if (credential !== userToken) throw new MetaRequestError('auth_error');
    return structuredClone(pages);
  }

  async subscribePage(pageId: string, accessToken: string): Promise<void> {
    if (!pages.some((page) => page.id === pageId && page.accessToken === accessToken))
      throw new MetaRequestError('auth_error');
  }

  async unsubscribePage(pageId: string, accessToken: string): Promise<void> {
    if (!pages.some((page) => page.id === pageId && page.accessToken === accessToken))
      throw new MetaRequestError('auth_error');
  }

  async isTokenValid(accessToken: string): Promise<boolean> {
    return pages.some((page) => page.accessToken === accessToken);
  }

  async send({ accountExternalId, accessToken }: ChannelCredentials, message: OutboundMessage) {
    const connected =
      message.channel === 'whatsapp'
        ? accountExternalId === fakeWhatsAppNumber.id && accessToken === businessToken
        : pages.some((page) => {
            const account = message.channel === 'messenger' ? page.id : page.instagram?.id;
            return account === accountExternalId && page.accessToken === accessToken;
          });
    if (!connected) throw new MetaRequestError('auth_error');
    const reference = JSON.stringify([message.channel, accountExternalId, message.operationKey]);
    const externalMessageId = `fake-${createHash('sha256').update(reference).digest('hex')}`;
    return { externalMessageId };
  }

  async showTyping(
    credentials: ChannelCredentials,
    target: Parameters<ChannelDriver['showTyping']>[1],
  ) {
    this.requireConnected(target.channel, credentials);
  }

  async replyToComment(
    credentials: ChannelCredentials,
    comment: Parameters<CommentDriver['replyToComment']>[1],
  ) {
    this.requireConnected(comment.channel, credentials);
    return {
      externalReplyId: `fake-reply-${fingerprint(comment.externalCommentId, comment.text)}`,
    };
  }

  async sendPrivateReply(
    credentials: ChannelCredentials,
    comment: Parameters<CommentDriver['sendPrivateReply']>[1],
  ) {
    this.requireConnected(comment.channel, credentials);
    return {
      externalMessageId: `fake-private-${fingerprint(comment.externalCommentId, comment.text)}`,
      recipientExternalId: `fake-author-${fingerprint(comment.externalCommentId)}`,
    };
  }

  async setCommentHidden(
    credentials: ChannelCredentials,
    comment: Parameters<CommentDriver['setCommentHidden']>[1],
  ) {
    this.requireConnected(comment.channel, credentials);
  }

  private requireConnected(
    channel: 'messenger' | 'instagram',
    { accountExternalId, accessToken }: ChannelCredentials,
  ) {
    const connected = pages.some((page) => {
      const account = channel === 'messenger' ? page.id : page.instagram?.id;
      return account === accountExternalId && page.accessToken === accessToken;
    });
    if (!connected) throw new MetaRequestError('auth_error');
  }

  async fetchProfile(accessToken: string) {
    return pages.some((page) => page.accessToken === accessToken)
      ? { name: 'Fake Customer' }
      : null;
  }

  // Development has no Meta CDN: a link containing "expired" behaves like an old one.
  async downloadMedia(accessToken: string, url: string, maxBytes: number): Promise<MediaDownload> {
    if (accessToken !== businessToken && !pages.some((page) => page.accessToken === accessToken))
      throw new MetaRequestError('auth_error');
    if (url.includes('expired')) return { kind: 'expired' };
    const bytes = new TextEncoder().encode('fake media');
    return bytes.byteLength > maxBytes
      ? { kind: 'too_large' }
      : { kind: 'downloaded', bytes, contentType: 'image/jpeg' };
  }
}
