// One interface per capability, one driver per vendor (messenger/, instagram/, whatsapp/).
// Drivers turn vendor payloads into these types; vendor shapes never reach core.
// See docs/rules/providers.md.

export type ChannelKind = 'messenger' | 'instagram' | 'whatsapp';

export type InboundAttachmentKind = 'image' | 'voice' | 'video' | 'file';

export type InboundAttachment = { kind: InboundAttachmentKind; url: string };

// Where a customer's first message came from. An ad that promotes a post carries both ids.
export type InboundReferral = {
  adId: string | null;
  postId: string | null;
  title: string | null;
  // The ad's picture as Meta shows it in the first message; null for a video or a text-only ad.
  photoUrl: string | null;
};

export type InboundMessage = {
  channel: ChannelKind;
  accountExternalId: string;
  externalConversationId: string;
  externalMessageId: string;
  replyToExternalMessageId?: string;
  senderExternalId: string;
  text: string | null;
  attachments: InboundAttachment[];
  referral: InboundReferral | null;
  sentAt: Date;
};

// A tap on a button the shop sent. The payload is the string the shop attached to that button.
export type InboundPostback = {
  channel: Exclude<ChannelKind, 'whatsapp'>;
  accountExternalId: string;
  senderExternalId: string;
  payload: string;
  occurredAt: Date;
};

// The customer unsent a message on Instagram.
export type InboundRemoval = {
  channel: 'instagram';
  accountExternalId: string;
  senderExternalId: string;
  externalMessageId: string;
  occurredAt: Date;
};

// A message the shop owner typed in the WhatsApp Business app on the phone that shares the number
// (coexistence). Meta sends it as an echo; it was not sent through Dakly.
export type OwnerAppMessage = {
  channel: 'whatsapp';
  accountExternalId: string;
  recipientExternalId: string;
  externalMessageId: string;
  // Null for a picture, voice note or other media: only text is stored.
  text: string | null;
  sentAt: Date;
};

export type ChannelReceipt = {
  accountExternalId: string;
  recipientExternalId: string;
  occurredAt: Date;
} & (
  | ({ channel: ChannelKind; kind: 'delivered' | 'read' } & (
      { externalMessageIds: string[] } | { through: Date }
    ))
  // Meta accepted the send and then could not deliver it; the code is Meta's own error code.
  | { channel: 'whatsapp'; kind: 'failed'; externalMessageIds: string[]; failureCode: number }
  | {
      channel: Exclude<ChannelKind, 'whatsapp'>;
      kind: 'echo';
      externalMessageId: string;
      operationKey: string;
      appExternalId: string;
    }
);

// An approved template with its body variables, sent when the 24-hour window is closed.
export type WhatsAppSendTemplate = {
  name: string;
  language: string;
  parameters: string[];
  // The https link of the picture a template with an image header carries.
  headerImageUrl?: string;
};

export type OutboundButton = { title: string; payload: string };

// A product card or a swipeable row of up to 10, sent as a Meta generic template.
export type OutboundCardButton =
  | { type: 'postback'; title: string; payload: string }
  | { type: 'link'; title: string; url: string };
export type OutboundCard = {
  elements: {
    title: string;
    subtitle: string;
    imageUrl?: string;
    buttons: OutboundCardButton[];
  }[];
};

// The Messenger and Instagram shapes, which share the Page-style send.
export type PageOutboundMessage = Exclude<OutboundMessage, { channel: 'whatsapp' }>;

export type OutboundMessage = {
  externalConversationId: string;
  text: string;
  operationKey: string;
  humanAgent?: boolean;
} & (
  | { channel: 'instagram'; imageUrl?: string; card?: OutboundCard }
  | { channel: 'messenger'; imageUrl?: string; buttons?: OutboundButton[]; card?: OutboundCard }
  // WhatsApp has no Human Agent tag: a reply goes out inside the 24-hour window or as a template.
  | { channel: 'whatsapp'; template?: WhatsAppSendTemplate }
);

// An expired link is a final answer; an outage is not, so the driver throws for that.
export type MediaDownload =
  | { kind: 'downloaded'; bytes: Uint8Array; contentType: string }
  | { kind: 'expired' }
  | { kind: 'too_large' };

export type SendResult = {
  externalMessageId: string;
  // Set when Meta refused the image and the text still went out.
  imageRejected?: true;
};

// A comment on one of the shop's own Facebook Page posts or Instagram media.
export type InboundComment = {
  channel: Exclude<ChannelKind, 'whatsapp'>;
  accountExternalId: string;
  externalPostId: string;
  externalCommentId: string;
  parentExternalCommentId: string | null;
  authorExternalId: string;
  authorName: string | null;
  text: string;
  commentedAt: Date;
};

type CommentTarget = {
  channel: Exclude<ChannelKind, 'whatsapp'>;
  externalCommentId: string;
};

export type CommentDriver = {
  parseComments(payload: unknown): InboundComment[];
  replyToComment(
    credentials: ChannelCredentials,
    comment: CommentTarget & { text: string },
  ): Promise<{ externalReplyId: string }>;
  // Meta allows one private reply per comment, within 7 days, and opens a chat with the author.
  sendPrivateReply(
    credentials: ChannelCredentials,
    comment: CommentTarget & { text: string },
  ): Promise<{ externalMessageId: string; recipientExternalId: string }>;
  setCommentHidden(
    credentials: ChannelCredentials,
    comment: CommentTarget & { hidden: boolean },
  ): Promise<void>;
};

// Meta gives a name only; it never gives a phone number or an email address.
export type ContactProfile = { name: string | null };

export type ProfileDriver = {
  // Null when Meta refuses the lookup, for example a missing permission or a blocked user.
  fetchProfile(
    accessToken: string,
    target: { channel: Exclude<ChannelKind, 'whatsapp'>; externalId: string },
  ): Promise<ContactProfile | null>;
};

export type ChannelDriver = {
  readonly kind: ChannelKind;
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean;
  parseWebhook(payload: unknown): InboundMessage[];
  parseReceipts(payload: unknown): ChannelReceipt[];
  parsePostbacks(payload: unknown): InboundPostback[];
  parseRemovals(payload: unknown): InboundRemoval[];
  parseOwnerMessages(payload: unknown): OwnerAppMessage[];
  send(credentials: ChannelCredentials, message: OutboundMessage): Promise<SendResult>;
  // Shows "typing" to the customer for up to 20 seconds, or until the next message arrives.
  showTyping(
    credentials: ChannelCredentials,
    target: { channel: Exclude<ChannelKind, 'whatsapp'>; recipientExternalId: string },
  ): Promise<void>;
  downloadMedia(accessToken: string, url: string, maxBytes: number): Promise<MediaDownload>;
};

export type ChannelCredentials = {
  accessToken: string;
  accountExternalId: string;
};

export type MetaPage = {
  id: string;
  name: string;
  accessToken: string;
  instagram: { id: string; name: string } | null;
};

export type MetaAuthorizationDriver = {
  authorizationUrl(state: string): string;
  exchangeAuthorizationCode(code: string): Promise<string>;
  listAccounts(userToken: string): Promise<MetaPage[]>;
  subscribePage(pageId: string, accessToken: string): Promise<void>;
  unsubscribePage(pageId: string, accessToken: string): Promise<void>;
};

// A number on a shop's WhatsApp Business Account, as the Cloud API reports it.
export type WhatsAppNumber = {
  id: string;
  displayPhoneNumber: string;
  verifiedName: string;
  qualityRating: string | null;
  messagingTier: string | null;
};

export type WhatsAppSignupToken = { accessToken: string; expiresInSeconds: number | null };

export type WhatsAppSignupDriver = {
  // The ids the browser needs to open Meta's Embedded Signup pop-up.
  signupConfiguration(): { appId: string; configId: string } | null;
  // Turns the pop-up's code into the shop's business token.
  exchangeSignupCode(code: string): Promise<WhatsAppSignupToken>;
  listNumbers(accessToken: string, wabaId: string): Promise<WhatsAppNumber[]>;
  subscribeBusinessAccount(accessToken: string, wabaId: string): Promise<void>;
  registerNumber(accessToken: string, phoneNumberId: string, pin: string): Promise<void>;
};

// A message template as Meta holds it. Status and category are Meta's words, already mapped.
export type WhatsAppTemplateButton =
  { type: 'quick_reply'; text: string } | { type: 'url'; text: string; url: string };

export type WhatsAppTemplateContent = {
  language: 'bn' | 'en';
  category: 'marketing' | 'utility';
  body: string;
  bodyExamples: string[];
  footer: string | null;
  buttons: WhatsAppTemplateButton[];
};

export type WhatsAppTemplate = Omit<WhatsAppTemplateContent, 'category' | 'language'> & {
  externalId: string;
  name: string;
  language: string;
  category: 'marketing' | 'utility' | 'authentication';
  status: 'pending' | 'approved' | 'rejected' | 'paused' | 'disabled';
  // Meta's reason code, for example INVALID_FORMAT; null when none was given.
  rejectionReason: string | null;
  qualityRating: 'green' | 'yellow' | 'red' | 'unknown';
  headerText: string | null;
  hasMediaHeader: boolean;
  // The kind of picture, video or file a template header carries; null for a text or no header.
  headerFormat: 'image' | 'video' | 'document' | null;
};

export type WhatsAppTemplateDriver = {
  listTemplates(accessToken: string, wabaId: string): Promise<WhatsAppTemplate[]>;
  submitTemplate(
    accessToken: string,
    wabaId: string,
    template: WhatsAppTemplateContent & { name: string; headerHandle?: string },
  ): Promise<{ externalId: string; status: WhatsAppTemplate['status'] }>;
  // Meta's resumable upload: the handle it returns is the example picture of an image header.
  uploadTemplateExample(
    accessToken: string,
    file: { bytes: Uint8Array; contentType: 'image/jpeg' | 'image/png' },
  ): Promise<string>;
  // Meta re-reviews an edited template; the name and language cannot change.
  editTemplate(
    accessToken: string,
    externalId: string,
    template: Pick<
      WhatsAppTemplateContent,
      'category' | 'body' | 'bodyExamples' | 'footer' | 'buttons'
    >,
  ): Promise<void>;
};

// A review result or a new rating for one template, named by the business account's id.
export type WhatsAppTemplateEvent = {
  accountExternalId: string;
  externalTemplateId: string;
} & (
  | { status: WhatsAppTemplate['status']; rejectionReason: string | null }
  | { qualityRating: WhatsAppTemplate['qualityRating'] }
);

export type MetaTokenHealthDriver = {
  isTokenValid(accessToken: string): Promise<boolean>;
};

export class MetaRequestError extends Error {
  constructor(
    readonly code: 'auth_error' | 'unavailable' | 'invalid_response' | 'rejected',
    // Graph error code and subcode, kept so logs and the inbox show the real refusal reason.
    readonly graphError?: { code: number; subcode?: number },
    readonly reason?:
      'window_closed' | 'recipient_unreachable' | 'meta_user_limit' | 'recipient_opted_out',
  ) {
    super('Meta request failed');
    this.name = 'MetaRequestError';
  }
}
