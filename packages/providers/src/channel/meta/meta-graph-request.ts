import { z } from 'zod';

import { MetaRequestError } from '../channel-driver';

export const graph = 'https://graph.facebook.com/v27.0/';

const graphErrorSchema = z.object({
  error: z.object({ code: z.number(), error_subcode: z.number().optional() }),
});
function responseError(status: number, payload: unknown, sending: boolean): MetaRequestError {
  const error = graphErrorSchema.safeParse(payload).data?.error;
  const code = error?.code ?? 0;
  const graphError = error ? { code, subcode: error.error_subcode } : undefined;
  if (status === 401 || [190, 459].includes(code))
    return new MetaRequestError('auth_error', graphError);
  if (sending) return sendResponseError(code, error?.error_subcode, graphError);
  return new MetaRequestError(permissionDenied(code) ? 'auth_error' : 'unavailable', graphError);
}

function sendResponseError(
  code: number,
  subcode: number | undefined,
  graphError: { code: number; subcode?: number } | undefined,
): MetaRequestError {
  if (
    (code === 10 && subcode === 2534077) ||
    (code === 200 && subcode === 2534041) ||
    (code === 100 && subcode === 2534013)
  )
    return new MetaRequestError('auth_error', graphError);
  if (permissionDenied(code) || [100, 551, 10903, 10904, ...whatsappRefusals].includes(code))
    return new MetaRequestError('rejected', graphError, rejectionReason(code, subcode));
  return new MetaRequestError('unavailable', graphError);
}

// WhatsApp Cloud API refusals that retrying cannot fix: 131047 is outside the 24-hour window and
// 131026 is a number that cannot receive WhatsApp. The rest are bad parameters or unsupported content,
// and 132000 to 132016 are template refusals: a missing, paused or disabled template, a wrong
// number of parameters or a parameter Meta will not take.
const whatsappRefusals = [
  131008, 131009, 131026, 131030, 131047, 131049, 131050, 131051, 131052, 131053, 132000, 132001,
  132005, 132007, 132012, 132015, 132016,
];

// 2018278: outside the 24 hour window. 2018001 and 551: no such person, or one who cannot be reached.
function rejectionReason(code: number, subcode?: number) {
  if ((code === 10 && subcode === 2018278) || code === 131047) return 'window_closed';
  // 131049: Meta limits marketing to this person for now. 131050: they stopped marketing messages.
  if (code === 131049) return 'meta_user_limit';
  if (code === 131050) return 'recipient_opted_out';
  if ((code === 100 && subcode === 2018001) || code === 551 || code === 131026)
    return 'recipient_unreachable';
  return undefined;
}

function permissionDenied(code: number): boolean {
  return code === 10 || (code >= 200 && code <= 299);
}

export async function graphRequest<T>(
  path: string,
  query: Record<string, string>,
  schema: z.ZodType<T>,
  options: {
    signal: AbortSignal;
    accessToken?: string;
    method?: 'POST' | 'DELETE';
    body?: string | Uint8Array;
    // Replaces the default headers, for a call that sends file bytes instead of JSON.
    headers?: Record<string, string>;
  },
): Promise<T> {
  const url = new URL(path, graph);
  url.search = new URLSearchParams(query).toString();
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(url, {
      signal: options.signal,
      method: options.method,
      redirect: 'error',
      body: options.body,
      headers: options.headers ?? {
        ...(options.accessToken && { authorization: `Bearer ${options.accessToken}` }),
        ...(options.body && { 'content-type': 'application/json' }),
      },
    });
    payload = await response.json();
  } catch {
    throw new MetaRequestError('unavailable');
  }
  if (!response.ok) throw responseError(response.status, payload, options.body !== undefined);
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new MetaRequestError('invalid_response');
  return parsed.data;
}
