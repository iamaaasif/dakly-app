import type {
  WebsiteChatHistory,
  WebsiteChatIdentifyInput,
  WebsiteChatUpload,
  WebsiteChatUploadInput,
  WebsiteChatPollResponse,
  WebsiteChatSession,
} from '@dakly/contracts/website-chat';

export type ApiFailure = {
  kind:
    'unauthorized' | 'invalid' | 'bot_check' | 'rate_limited' | 'forbidden' | 'network' | 'server';
};

// The API answers errors as { error: { code } }. Only a few codes change what the widget does.
function failureFor(status: number, code: string | undefined): ApiFailure {
  if (status === 401) return { kind: 'unauthorized' };
  if (status === 400) return { kind: 'invalid' };
  if (code === 'WEBSITE_CHAT_BOT_CHECK_FAILED') return { kind: 'bot_check' };
  if (status === 429) return { kind: 'rate_limited' };
  if (status === 403 || status === 404) return { kind: 'forbidden' };
  return { kind: 'server' };
}

export type Result<T> = { ok: true; value: T } | { ok: false; failure: ApiFailure };

const TIMEOUT_MS = 15_000;
// A long poll is held by the server for 25 seconds.
const POLL_TIMEOUT_MS = 40_000;
// A 5 MB photo on a slow phone connection needs more than a text request does.
const PHOTO_TIMEOUT_MS = 60_000;

export class Api {
  token: string | undefined;

  constructor(
    private readonly base: string,
    private readonly fetcher: typeof fetch = (...args) => fetch(...args),
  ) {}

  startSession(siteKey: string, visitorToken: string | undefined) {
    return this.call<WebsiteChatSession>('session', 'POST', { siteKey, visitorToken });
  }

  history(after: string | undefined) {
    const query = after ? `?after=${after}&limit=100` : '?limit=100';
    return this.call<WebsiteChatHistory>(`messages${query}`, 'GET');
  }

  send(message: {
    clientMessageId: string;
    text: string;
    uploadIds?: string[];
    botCheckToken?: string;
  }) {
    return this.call<{ stored: boolean }>('messages', 'POST', {
      uploadIds: [],
      pageUrl: currentPage(),
      ...message,
    });
  }

  savePhone(phone: string) {
    return this.call<{ saved: boolean }>('phone', 'POST', { phone });
  }

  identify(details: WebsiteChatIdentifyInput) {
    return this.call<{ saved: boolean }>('identify', 'POST', details);
  }

  requestCallback(request: {
    clientMessageId: string;
    phone: string;
    note: string;
    language: 'en' | 'bn';
    botCheckToken?: string;
  }) {
    return this.call<{ stored: boolean }>('callback', 'POST', {
      pageUrl: currentPage(),
      ...request,
    });
  }

  uploadSlot(input: WebsiteChatUploadInput) {
    return this.call<WebsiteChatUpload>('uploads', 'POST', input);
  }

  // The presigned link takes the file as it is and no Authorization header.
  async putPhoto(url: string, file: Blob): Promise<boolean> {
    try {
      const response = await this.fetcher(url, {
        method: 'PUT',
        headers: { 'Content-Type': file.type },
        body: file,
        signal: AbortSignal.timeout(PHOTO_TIMEOUT_MS),
      });
      return response.ok;
    } catch {
      return false;
    }
  }

  poll(lastId: string | undefined, signal: AbortSignal) {
    return this.call<WebsiteChatPollResponse>('poll', 'POST', { lastId }, signal, POLL_TIMEOUT_MS);
  }

  private async call<T>(
    path: string,
    method: 'GET' | 'POST',
    body?: unknown,
    signal?: AbortSignal,
    timeoutMs = TIMEOUT_MS,
  ): Promise<Result<T>> {
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      const response = await this.fetcher(`${this.base}/public/website-chat/${path}`, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
      if (response.ok) return { ok: true, value: (await response.json()) as T };
      const error = (await response.json().catch(() => undefined)) as
        { error?: { code?: string } } | undefined;
      return { ok: false, failure: failureFor(response.status, error?.error?.code) };
    } catch {
      return { ok: false, failure: { kind: 'network' } };
    }
  }
}

// Query and fragment can hold private data, so only the path is sent. The API refuses a longer
// address than this, which would block the message, so a long one is left out.
function currentPage(): string | undefined {
  const { origin, pathname } = globalThis.location;
  const page = `${origin}${pathname}`;
  return /^https?:/.test(page) && page.length <= 500 ? page : undefined;
}
