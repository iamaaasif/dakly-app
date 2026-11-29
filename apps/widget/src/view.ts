import type { ChatMessage } from './chat-state';
import { readableOn } from './contrast';
import type { Strings } from './strings';
import { styles } from './styles';

export type Banner = 'none' | 'offline' | 'reconnecting' | 'ended' | 'bot_check' | 'rate_limited';

export type ViewModel = {
  isOpen: boolean;
  messages: ChatMessage[];
  greeting: string;
  lastSeenIndex: number;
  isTyping: boolean;
  banner: Banner;
};

export type ViewActions = {
  open: () => void;
  close: () => void;
  send: (text: string) => void;
  retry: (clientId: string) => void;
};

const bannerKey = {
  offline: 'offline',
  reconnecting: 'reconnecting',
  ended: 'ended',
  bot_check: 'botCheck',
  rate_limited: 'rateLimited',
} as const;

const CHAT_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';

// Plain DOM, and message text only ever goes in through textContent, so a message can never
// become markup on the shop's page.
export class View {
  private readonly launcher: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly list: HTMLElement;
  private readonly typing: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly input: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private lastRendered = 0;

  constructor(
    host: HTMLElement,
    private readonly strings: Strings,
    brand: { color: string; position: 'left' | 'right' },
    private readonly actions: ViewActions,
  ) {
    host.dataset.position = brand.position;
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    host.style.setProperty('--brand', brand.color);
    host.style.setProperty('--on-brand', readableOn(brand.color));
    this.launcher = this.button('launcher', strings.open, CHAT_ICON);
    this.launcher.onclick = actions.open;
    this.panel = document.createElement('section');
    this.panel.className = 'panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-label', strings.title);
    this.panel.hidden = true;
    const header = document.createElement('header');
    const title = document.createElement('span');
    title.textContent = strings.title;
    const close = this.button('close', strings.close, '×');
    close.onclick = actions.close;
    header.append(title, close);
    this.list = document.createElement('div');
    this.list.className = 'messages';
    this.list.setAttribute('role', 'log');
    this.list.setAttribute('aria-live', 'polite');
    this.typing = document.createElement('div');
    this.typing.className = 'typing';
    this.banner = document.createElement('div');
    this.banner.className = 'banner';
    this.banner.hidden = true;
    this.banner.setAttribute('role', 'status');
    const form = document.createElement('form');
    this.input = document.createElement('textarea');
    this.input.rows = 1;
    this.input.placeholder = strings.placeholder;
    this.input.setAttribute('aria-label', strings.placeholder);
    this.input.maxLength = 2000;
    this.sendButton = this.button('send', strings.send, strings.send);
    this.sendButton.type = 'submit';
    form.append(this.input, this.sendButton);
    form.onsubmit = (event) => {
      event.preventDefault();
      this.submit();
    };
    // Enter sends; Shift+Enter is a new line. A Bangla keyboard composes with Enter too, so a
    // key press during composition is left alone.
    this.input.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        this.submit();
      }
    };
    this.panel.append(header, this.list, this.typing, this.banner, form);
    root.append(style, this.launcher, this.panel);
  }

  render(model: ViewModel) {
    this.launcher.hidden = model.isOpen;
    this.panel.hidden = !model.isOpen;
    this.banner.hidden = model.banner === 'none';
    if (model.banner !== 'none') this.banner.textContent = this.strings[bannerKey[model.banner]];
    this.typing.textContent = model.isTyping ? this.strings.typing : '';
    this.sendButton.disabled = model.banner === 'ended';
    if (!model.isOpen) return;
    const isNearBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80;
    this.list.replaceChildren(...this.bubbles(model));
    if (isNearBottom || model.messages.length !== this.lastRendered)
      this.list.scrollTop = this.list.scrollHeight;
    this.lastRendered = model.messages.length;
  }

  focus() {
    this.input.focus();
  }

  private bubbles(model: ViewModel): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    if (model.greeting) nodes.push(this.bubble('shop', model.greeting));
    model.messages.forEach((message, index) => {
      const node = this.bubble(message.from, message.text);
      if (message.status === 'sending') node.classList.add('sending');
      if (message.status === 'failed' && message.clientId) {
        node.classList.add('failed');
        node.setAttribute('role', 'button');
        node.tabIndex = 0;
        node.title = this.strings.failed;
        const retry = () => this.actions.retry(message.clientId!);
        node.onclick = retry;
        node.onkeydown = (event) => (event.key === 'Enter' ? retry() : undefined);
      }
      nodes.push(node);
      if (message.status === 'failed') nodes.push(this.note(this.strings.failed));
      else if (index === model.lastSeenIndex) nodes.push(this.note(this.strings.seen));
    });
    return nodes;
  }

  private bubble(from: ChatMessage['from'], text: string) {
    const node = document.createElement('div');
    node.className = `bubble ${from}`;
    node.textContent = text;
    return node;
  }

  private note(text: string) {
    const node = document.createElement('div');
    node.className = 'note';
    node.textContent = text;
    return node;
  }

  private button(className: string, label: string, content: string) {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = className;
    node.setAttribute('aria-label', label);
    if (content.startsWith('<svg')) node.innerHTML = content;
    else node.textContent = content;
    return node;
  }

  private submit() {
    const text = this.input.value.trim();
    if (!text) return;
    this.input.value = '';
    this.actions.send(text);
  }
}
