import { Api } from './api';
import { solveBotCheck } from './bot-check';
import { Controller } from './controller';
import { Storage } from './storage';
import { detectLanguage, stringsFor } from './strings';
import { View } from './view';
import { installCommands } from './visitor-details';

declare const __API_URL__: string;

// The snippet: <script src=".../widget.js" data-site-key="dk_site_..." async></script>
function boot() {
  const script = document.currentScript as HTMLScriptElement | null;
  const siteKey = script?.dataset.siteKey;
  if (!siteKey || document.getElementById('dakly-widget')) return;
  const base = script?.dataset.api ?? __API_URL__;
  const language = detectLanguage(script?.dataset.lang, navigator.language);
  const strings = stringsFor(language);
  const host = document.createElement('div');
  host.id = 'dakly-widget';
  let view: View | undefined;
  const controller: Controller = new Controller({
    api: new Api(base),
    siteKey,
    storage: new Storage(siteKey),
    socketUrl: `${base.replace(/^http/, 'ws')}/realtime/visitor`,
    now: () => Date.now(),
    newId: () => crypto.randomUUID(),
    previewUrl: (file) => URL.createObjectURL(file),
    language,
    pathname: () => location.pathname,
    solveBotCheck: () => solveBotCheck(base),
    onChange: (model) => view?.render(model),
  });
  installCommands(window as { dakly?: unknown[] }, (details) => void controller.identify(details));
  void controller.init().then((saved) => {
    // No saved look and no answer from the server: the page gets no widget rather than a broken one.
    if (!saved) return;
    view = new View(
      host,
      strings,
      {
        color: saved.widget.color,
        position: saved.widget.position,
        locale: language === 'bn' ? 'bn-BD' : 'en-BD',
      },
      {
        open: () => {
          void controller.open().then(() => view?.focus());
        },
        close: () => controller.close(),
        send: (text) => void controller.send(text),
        tapCardButton: (title) => void controller.send(title),
        sendPhoto: (file) => void controller.sendPhoto(file),
        savePhone: (phone) => void controller.savePhone(phone),
        skipPhone: () => controller.skipPhone(),
        openCallback: () => controller.openCallback(),
        closeCallback: () => controller.closeCallback(),
        requestCallback: (phone, note) => void controller.requestCallback(phone, note),
        retry: (clientId) => void controller.retry(clientId),
      },
    );
    document.body.append(host);
    window.addEventListener('online', () => controller.setOnline(true));
    window.addEventListener('offline', () => controller.setOnline(false));
    document.addEventListener('visibilitychange', () =>
      controller.setVisible(document.visibilityState === 'visible'),
    );
  });
}

boot();
