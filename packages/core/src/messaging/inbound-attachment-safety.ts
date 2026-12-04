import {
  inboundAttachmentLimits,
  type MessageAttachment,
  type messageAttachmentFailures,
} from '@dakly/contracts/chats';

import type { UploadSafetyService } from '../platform/file-storage/upload-safety.service';
import { matchesInboundBinaryType } from './inbound-binary-type';

type Failure = (typeof messageAttachmentFailures)[number];

const screeningFailures = {
  invalid: 'type_not_allowed',
  infected: 'rejected',
  unavailable: 'unavailable',
  too_large: 'too_large',
} as const satisfies Record<string, Failure>;

export const screenedInboundAttachmentKey = (storeId: string, messageId: string, index: number) =>
  `stores/${storeId}/messages/${messageId}/${index}/screened`;

export async function screenInboundAttachment(
  uploads: UploadSafetyService,
  kind: MessageAttachment['kind'],
  { bytes, contentType }: { bytes: Uint8Array; contentType: string },
): Promise<Uint8Array | Failure> {
  const { maxBytes, contentTypes } = inboundAttachmentLimits[kind];
  const allowedTypes: readonly string[] = contentTypes;
  if (!allowedTypes.includes(contentType) || bytes.byteLength === 0) return 'type_not_allowed';
  if (bytes.byteLength > maxBytes) return 'too_large';

  return screenAllowedType(uploads, kind, { bytes, contentType }, maxBytes);
}

async function screenAllowedType(
  uploads: UploadSafetyService,
  kind: MessageAttachment['kind'],
  { bytes, contentType }: { bytes: Uint8Array; contentType: string },
  maxBytes: number,
): Promise<Uint8Array | Failure> {
  if (kind === 'image') {
    const screened = await uploads.screenImage(bytes, contentType, maxBytes);
    return screened.kind === 'image' ? screened.bytes : screeningFailures[screened.kind];
  }
  if (kind === 'file' && (contentType === 'application/pdf' || contentType === 'text/plain')) {
    const screened = await uploads.screenDocument(bytes, contentType);
    return screened.kind === 'pdf' || screened.kind === 'text'
      ? bytes
      : screeningFailures[screened.kind];
  }

  if (!(await matchesInboundBinaryType(bytes, contentType))) return 'type_not_allowed';
  const verdict = await uploads.scan(bytes);
  return verdict === 'clean' ? bytes : screeningFailures[verdict];
}
