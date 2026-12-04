import type { channelConnectionKinds } from '@dakly/contracts/channels';
import type { MessageAttachment, messageAttachmentKinds } from '@dakly/contracts/chats';

export type ReceiveOutcome =
  | 'stored'
  | 'duplicate'
  | 'unknown_account'
  | 'unknown_contact'
  | 'stale_delivery'
  | 'invalid_timestamp';

export type InboundAttachmentInput = {
  content: string | null;
  attachments: { kind: (typeof messageAttachmentKinds)[number]; sourceUrl: string }[];
  // Photos a website visitor uploaded to our own storage, already checked.
  storedImages?: { objectKey: string; contentType: string; sizeBytes: number }[];
};

// Meta attachments arrive as links to copy; a website visitor's photo is already in our storage.
export function inboundAttachments({
  attachments,
  storedImages = [],
}: Pick<InboundAttachmentInput, 'attachments' | 'storedImages'>): MessageAttachment[] {
  return [
    ...attachments.map((item): MessageAttachment => ({ ...item, status: 'pending' })),
    ...storedImages.map((image): MessageAttachment => ({
      kind: 'image',
      status: 'stored',
      ...image,
    })),
  ];
}

const attachmentPreviews = {
  image: 'Photo',
  voice: 'Voice message',
  video: 'Video',
  file: 'File',
} as const;

// The chat list line: the text, or what kind of attachment came alone.
export function inboundPreview(input: InboundAttachmentInput): string {
  return input.content
    ? input.content.slice(0, 160)
    : attachmentPreviews[inboundAttachments(input)[0]!.kind];
}

export type InboundMessageInput = InboundAttachmentInput & {
  kind: (typeof channelConnectionKinds)[number];
  externalAccountId: string;
  externalSenderId: string;
  externalMessageId: string;
  replyToExternalMessageId?: string;
  // The Meta ad or post the customer came from, when the message carried one.
  referral?: {
    adId: string | null;
    postId: string | null;
    title: string | null;
    photoUrl: string | null;
  } | null;
  sentAt: Date;
  receivedAt: Date;
};

export type PostbackInput = Omit<
  InboundMessageInput,
  'externalMessageId' | 'replyToExternalMessageId' | 'content' | 'attachments' | 'referral' | 'kind'
> & {
  kind: 'facebook_page' | 'instagram';
  payload: string;
};
