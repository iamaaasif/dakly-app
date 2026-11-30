// Turnstile runs inside an iframe served by Dakly's API, so Cloudflare only ever sees Dakly's host
// and no shop site has to be added to the Turnstile hostname list. The iframe sends the token back
// with postMessage; only a message from that iframe and that origin is read.
const TIMEOUT_MS = 120_000;
const HIDDEN = 'position:fixed;width:0;height:0;border:0;bottom:80px;right:16px;z-index:2147483001';
const SHOWN =
  'position:fixed;width:300px;height:65px;border:0;bottom:80px;right:16px;z-index:2147483001';

type FrameMessage = { type: 'token'; token: string } | { type: 'show' | 'hide' | 'error' };

const SIGNALS = ['show', 'hide', 'error'];

export function readFrameMessage(data: unknown): FrameMessage | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { source, type, token } = data as Record<string, unknown>;
  if (source !== 'dakly-bot-check') return undefined;
  if (type === 'token') return isToken(token) ? { type, token } : undefined;
  return typeof type === 'string' && SIGNALS.includes(type)
    ? ({ type } as FrameMessage)
    : undefined;
}

const isToken = (token: unknown): token is string =>
  typeof token === 'string' && token.length > 0 && token.length <= 4096;

export function solveBotCheck(apiBase: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const url = new URL(`${apiBase}/public/website-chat/bot-check`);
    url.searchParams.set('parent', location.origin);
    const frame = document.createElement('iframe');
    frame.title = 'Security check';
    frame.style.cssText = HIDDEN;
    frame.src = url.href;
    const finish = (token: string | undefined) => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      frame.remove();
      resolve(token);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== url.origin || event.source !== frame.contentWindow) return;
      const message = readFrameMessage(event.data);
      if (!message) return;
      if (message.type === 'token') return finish(message.token);
      if (message.type === 'error') return finish(undefined);
      frame.style.cssText = message.type === 'show' ? SHOWN : HIDDEN;
    };
    const timer = setTimeout(() => finish(undefined), TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    document.body.append(frame);
  });
}
