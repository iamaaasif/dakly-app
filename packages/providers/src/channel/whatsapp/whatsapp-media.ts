import { z } from 'zod';

import { MetaRequestError } from '../channel-driver';
import { graph, graphRequest } from '../meta/meta-graph-request';

const requestTimeoutMs = 5000;
const lookupResponseSchema = z.object({ url: z.url() });

// A WhatsApp message names its media by id; the download link needs a second call with the token.
// The id travels in the attachment as this Graph link so the copy job treats every channel alike.
export function whatsAppMediaLookupUrl(mediaId: string): string {
  return new URL(encodeURIComponent(mediaId), graph).href;
}

export function isWhatsAppMediaLookupUrl(url: string): boolean {
  const { href } = new URL(url);
  return href.startsWith(graph) && /^\d{1,30}$/.test(href.slice(graph.length));
}

export async function resolveWhatsAppMediaUrl(accessToken: string, lookupUrl: string) {
  if (!isWhatsAppMediaLookupUrl(lookupUrl)) throw new MetaRequestError('rejected');
  const response = await graphRequest(
    new URL(lookupUrl).pathname.split('/').pop() ?? '',
    {},
    lookupResponseSchema,
    { accessToken, signal: AbortSignal.timeout(requestTimeoutMs) },
  );
  return response.url;
}
