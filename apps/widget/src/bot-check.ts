// Cloudflare Turnstile, loaded only when the shop's chat asks for it and only when a first
// message is refused. It renders outside the shadow root because Turnstile cannot run inside one.
type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      'error-callback': () => void;
      appearance: 'interaction-only';
    },
  ) => string;
  remove: (id: string) => void;
};

type TurnstileWindow = Window & { turnstile?: TurnstileApi };

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export function solveBotCheck(siteKey: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const load = () => {
      const turnstile = (window as TurnstileWindow).turnstile;
      if (!turnstile) return resolve(undefined);
      const container = document.createElement('div');
      container.style.cssText = 'position:fixed;bottom:80px;right:16px;z-index:2147483001';
      document.body.append(container);
      const done = (token: string | undefined) => {
        container.remove();
        resolve(token);
      };
      turnstile.render(container, {
        sitekey: siteKey,
        appearance: 'interaction-only',
        callback: (token) => done(token),
        'error-callback': () => done(undefined),
      });
    };
    if ((window as TurnstileWindow).turnstile) return load();
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = load;
    script.onerror = () => resolve(undefined);
    document.head.append(script);
  });
}
