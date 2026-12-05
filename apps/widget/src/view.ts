import type { ChatMessage } from './chat-state';
import { readableOn, readableOnWhite } from './contrast';
import type { Strings } from './strings';
import { styles } from './styles';

export type Banner =
  | 'none'
  | 'offline'
  | 'reconnecting'
  | 'ended'
  | 'bot_check'
  | 'rate_limited'
  | 'photoRefused'
  | 'photoFailed';

export type PhoneAsk = 'none' | 'ask' | 'invalid' | 'thanks';

// The call-back form: closed, open, open with a wrong number, or done.
export type CallbackState = 'closed' | 'form' | 'invalid' | 'thanks';

export type ViewModel = {
  phone: PhoneAsk;
  callback: CallbackState;
  isOpen: boolean;
  messages: ChatMessage[];
  greeting: string;
  // Shown under the greeting while the shop is closed, when the shop wrote one.
  hoursMessage: string;
  lastSeenIndex: number;
  isTyping: boolean;
  // Whether the AI answers visitors now; the header says who is on the other side.
  isAiLive: boolean;
  banner: Banner;
};

export type ViewActions = {
  open: () => void;
  close: () => void;
  send: (text: string) => void;
  // A card button that asks something is sent as the visitor's own words.
  tapCardButton: (title: string) => void;
  sendPhoto: (file: File) => void;
  savePhone: (phone: string) => void;
  skipPhone: () => void;
  openCallback: () => void;
  closeCallback: () => void;
  requestCallback: (phone: string, note: string) => void;
  retry: (clientId: string) => void;
};

const NUDGE_DELAY_MS = 4000;

function isPhone() {
  return typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches;
}

const bannerKey = {
  offline: 'offline',
  reconnecting: 'reconnecting',
  ended: 'ended',
  bot_check: 'botCheck',
  rate_limited: 'rateLimited',
  photoRefused: 'photoRefused',
  photoFailed: 'photoFailed',
} as const;

const CHAT_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';

const SEND_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12 2-12 2z"/></svg>';

const RETRY_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';

const CALL_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>';

const ATTACH_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>';

// Plain DOM, and message text only ever goes in through textContent, so a message can never
// become markup on the shop's page.
export class View {
  private readonly launcher: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly list: HTMLElement;
  private readonly typing: HTMLElement;
  private readonly typingLabel: HTMLElement;
  private readonly phoneBox: HTMLElement;
  private phoneForm!: HTMLFormElement;
  private phoneInput!: HTMLInputElement;
  private phoneMessage!: HTMLElement;
  private readonly callbackBox: HTMLElement;
  private callbackForm!: HTMLFormElement;
  private callbackPhone!: HTMLInputElement;
  private callbackNote!: HTMLInputElement;
  private callbackMessage!: HTMLElement;
  private readonly banner: HTMLElement;
  private input!: HTMLTextAreaElement;
  private sendButton!: HTMLButtonElement;
  private readonly badge: HTMLElement;
  private readonly nudge: HTMLElement;
  private readonly nudgeText: HTMLButtonElement;
  private readonly status: HTMLElement;
  private isBlocked = false;
  private savedOverflow = '';
  private isHistoryEntry = false;
  private lastRendered = 0;
  private wasOpen = false;
  private nudgeTimer?: ReturnType<typeof setTimeout>;
  private nudgeDone = false;
  private readonly time: Intl.DateTimeFormat;

  constructor(
    host: HTMLElement,
    private readonly strings: Strings,
    brand: { color: string; position: 'left' | 'right'; locale: string },
    private readonly actions: ViewActions,
  ) {
    host.dataset.position = brand.position;
    this.time = new Intl.DateTimeFormat(brand.locale, { hour: 'numeric', minute: '2-digit' });
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    host.style.setProperty('--brand', brand.color);
    host.style.setProperty('--on-brand', readableOn(brand.color));
    host.style.setProperty('--brand-text', readableOnWhite(brand.color));
    this.launcher = this.button('launcher', strings.open, CHAT_ICON);
    this.launcher.onclick = actions.open;
    this.badge = document.createElement('span');
    this.badge.className = 'badge';
    this.badge.textContent = '1';
    this.badge.hidden = true;
    this.badge.setAttribute('role', 'img');
    this.badge.setAttribute('aria-label', strings.greetingBadge);
    this.launcher.append(this.badge);
    this.nudge = document.createElement('div');
    this.nudge.className = 'nudge gone';
    this.nudgeText = this.button('nudge-text', strings.open, '');
    this.nudgeText.removeAttribute('aria-label');
    this.nudgeText.onclick = actions.open;
    const dismiss = this.button('nudge-close', strings.close, CLOSE_ICON);
    dismiss.onclick = () => this.hideNudge(true);
    this.nudge.append(this.nudgeText, dismiss);
    this.panel = document.createElement('section');
    this.panel.className = 'panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-labelledby', 'dakly-title');
    this.panel.inert = true;
    const header = document.createElement('header');
    const avatar = document.createElement('span');
    avatar.className = 'avatar';
    avatar.innerHTML = CHAT_ICON;
    const heading = document.createElement('div');
    heading.className = 'heading';
    const title = document.createElement('span');
    title.className = 'title';
    title.id = 'dakly-title';
    title.textContent = strings.title;
    this.status = document.createElement('span');
    this.status.className = 'status';
    heading.append(title, this.status);
    const close = this.button('close', strings.close, CLOSE_ICON);
    close.onclick = actions.close;
    const callback = this.button('call', strings.callback, CALL_ICON);
    callback.onclick = actions.openCallback;
    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    buttons.append(callback, close);
    header.append(avatar, heading, buttons);
    this.list = document.createElement('div');
    this.list.className = 'messages';
    this.list.setAttribute('role', 'log');
    this.list.setAttribute('aria-live', 'polite');
    this.typing = document.createElement('div');
    this.typing.className = 'typing-row typing';
    this.typingLabel = document.createElement('span');
    this.typingLabel.className = 'sr-only';
    this.typing.append(
      this.typingLabel,
      document.createElement('i'),
      document.createElement('i'),
      document.createElement('i'),
    );
    this.banner = document.createElement('div');
    this.banner.className = 'banner';
    this.banner.hidden = true;
    this.banner.setAttribute('role', 'status');
    const form = this.buildForm(strings, actions);
    this.phoneBox = this.buildPhoneBox(strings, actions);
    this.callbackBox = this.buildCallbackBox(strings, actions);
    this.panel.append(header, this.list, this.callbackBox, this.phoneBox, this.banner, form);
    this.panel.onkeydown = (event) => this.keepFocusInside(event, root);
    root.append(style, this.nudge, this.launcher, this.panel);
    this.watchPhoneChrome(host);
  }

  private buildPhoneBox(strings: Strings, actions: ViewActions) {
    const box = document.createElement('div');
    box.className = 'phone';
    box.hidden = true;
    this.phoneMessage = document.createElement('p');
    this.phoneForm = document.createElement('form');
    this.phoneInput = document.createElement('input');
    this.phoneInput.type = 'tel';
    this.phoneInput.inputMode = 'numeric';
    this.phoneInput.autocomplete = 'tel';
    this.phoneInput.placeholder = strings.phonePlaceholder;
    this.phoneInput.setAttribute('aria-label', strings.phoneAsk);
    const save = this.button('save', strings.phoneSave, strings.phoneSave);
    save.type = 'submit';
    const skip = this.button('skip', strings.phoneSkip, strings.phoneSkip);
    skip.onclick = actions.skipPhone;
    this.phoneForm.append(this.phoneInput, save, skip);
    this.phoneForm.onsubmit = (event) => {
      event.preventDefault();
      const phone = this.phoneInput.value.trim();
      if (phone) actions.savePhone(phone);
    };
    box.append(this.phoneMessage, this.phoneForm);
    return box;
  }

  private buildCallbackBox(strings: Strings, actions: ViewActions) {
    const box = document.createElement('div');
    box.className = 'callback';
    box.hidden = true;
    this.callbackMessage = document.createElement('p');
    this.callbackForm = document.createElement('form');
    this.callbackPhone = document.createElement('input');
    this.callbackPhone.type = 'tel';
    this.callbackPhone.inputMode = 'numeric';
    this.callbackPhone.autocomplete = 'tel';
    this.callbackPhone.placeholder = strings.phonePlaceholder;
    this.callbackPhone.setAttribute('aria-label', strings.callbackAsk);
    this.callbackNote = document.createElement('input');
    this.callbackNote.maxLength = 300;
    this.callbackNote.placeholder = strings.callbackNote;
    this.callbackNote.setAttribute('aria-label', strings.callbackNote);
    const send = this.button('save', strings.callbackSend, strings.callbackSend);
    send.type = 'submit';
    const cancel = this.button('skip', strings.callbackCancel, strings.callbackCancel);
    cancel.onclick = actions.closeCallback;
    this.callbackForm.append(this.callbackPhone, this.callbackNote, send, cancel);
    this.callbackForm.onsubmit = (event) => {
      event.preventDefault();
      const phone = this.callbackPhone.value.trim();
      if (phone) actions.requestCallback(phone, this.callbackNote.value.trim());
    };
    box.append(this.callbackMessage, this.callbackForm);
    return box;
  }

  private buildForm(strings: Strings, actions: ViewActions) {
    const form = document.createElement('form');
    form.className = 'composer';
    this.input = document.createElement('textarea');
    this.input.rows = 1;
    this.input.placeholder = strings.placeholder;
    this.input.setAttribute('aria-label', strings.placeholder);
    this.input.maxLength = 2000;
    this.sendButton = this.button('send', strings.send, SEND_ICON);
    this.sendButton.type = 'submit';
    const file = document.createElement('input');
    file.type = 'file';
    file.accept = 'image/jpeg,image/png,image/webp';
    file.hidden = true;
    file.onchange = () => {
      const chosen = file.files?.[0];
      file.value = '';
      if (chosen) actions.sendPhoto(chosen);
    };
    const attach = this.button('attach', strings.attach, ATTACH_ICON);
    attach.onclick = () => file.click();
    form.append(attach, this.input, this.sendButton, file);
    form.onsubmit = (event) => {
      event.preventDefault();
      this.submit();
    };
    // The field grows with the text up to its CSS limit, then scrolls.
    this.input.oninput = () => {
      this.growInput();
      this.sendButton.disabled = this.isBlocked || !this.input.value.trim();
    };
    this.sendButton.disabled = true;
    // Enter sends; Shift+Enter is a new line. A Bangla keyboard composes with Enter too, so a
    // key press during composition is left alone.
    this.input.onkeydown = (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        this.submit();
      }
    };
    return form;
  }

  render(model: ViewModel) {
    this.launcher.classList.toggle('gone', model.isOpen);
    this.launcher.tabIndex = model.isOpen ? -1 : 0;
    this.panel.classList.toggle('open', model.isOpen);
    this.panel.inert = !model.isOpen;
    this.panel.setAttribute('aria-modal', String(model.isOpen));
    this.status.textContent = model.isAiLive ? this.strings.statusAi : this.strings.statusTeam;
    this.showNudge(model);
    this.banner.hidden = model.banner === 'none';
    if (model.banner !== 'none') this.banner.textContent = this.strings[bannerKey[model.banner]];
    this.callbackBox.hidden = model.callback === 'closed' || !model.isOpen;
    this.callbackForm.hidden = model.callback === 'thanks';
    const callbackKey = {
      form: 'callbackAsk',
      invalid: 'callbackInvalid',
      thanks: 'callbackThanks',
    } as const;
    if (model.callback !== 'closed')
      this.callbackMessage.textContent = this.strings[callbackKey[model.callback]];
    this.phoneBox.hidden = model.phone === 'none' || !model.isOpen;
    this.phoneForm.hidden = model.phone === 'thanks';
    const phoneKey = { ask: 'phoneAsk', invalid: 'phoneInvalid', thanks: 'phoneThanks' } as const;
    if (model.phone !== 'none') this.phoneMessage.textContent = this.strings[phoneKey[model.phone]];
    this.typingLabel.textContent = model.isTyping ? this.strings.typing : '';
    this.isBlocked = model.banner === 'ended';
    this.sendButton.disabled = this.isBlocked || !this.input.value.trim();
    this.moveFocus(model.isOpen);
    if (!model.isOpen) return;
    const isNearBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80;
    this.list.replaceChildren(...this.bubbles(model));
    const rendered = model.messages.length + (model.isTyping ? 1 : 0);
    if (isNearBottom || rendered !== this.lastRendered)
      this.list.scrollTop = this.list.scrollHeight;
    this.lastRendered = rendered;
  }

  // A new visitor who has not opened the chat sees the greeting beside the launcher once, a few
  // seconds after the page loads, so the window announces itself without taking over the page.
  private showNudge(model: ViewModel) {
    if (model.isOpen) this.hideNudge(true);
    if (this.nudgeDone || !model.greeting || this.nudgeTimer) return;
    this.nudgeText.textContent = model.greeting;
    this.nudgeTimer = setTimeout(() => {
      this.nudge.classList.remove('gone');
      this.badge.hidden = false;
    }, NUDGE_DELAY_MS);
  }

  private hideNudge(isFinal: boolean) {
    clearTimeout(this.nudgeTimer);
    this.nudge.classList.add('gone');
    this.badge.hidden = true;
    if (isFinal) this.nudgeDone = true;
  }

  // Focus goes to the field when the window opens (the caller) and back to the launcher when it
  // closes, so a keyboard visitor is never left on a hidden control.
  private moveFocus(isOpen: boolean) {
    if (this.wasOpen && !isOpen) this.launcher.focus();
    if (isOpen !== this.wasOpen) this.lockPage(isOpen);
    this.wasOpen = isOpen;
  }

  private keepFocusInside(event: KeyboardEvent, root: ShadowRoot) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.actions.close();
      return;
    }
    if (event.key !== 'Tab') return;
    const stops = [
      ...this.panel.querySelectorAll<HTMLElement>('button, a[href], input, textarea'),
    ].filter(
      (node) =>
        !node.closest('[hidden]') &&
        !(node as HTMLButtonElement).disabled &&
        (node as HTMLInputElement).type !== 'file',
    );
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return;
    const active = root.activeElement;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // On a phone the chat is a full-screen sheet: the page behind it stops scrolling, the sheet
  // follows the visible area when the keyboard opens, and the back button closes it.
  private lockPage(isOpen: boolean) {
    if (!isPhone()) return;
    const page = document.documentElement;
    if (isOpen) {
      this.savedOverflow = page.style.overflow;
      page.style.overflow = 'hidden';
      history.pushState({ daklyChat: true }, '');
      this.isHistoryEntry = true;
    } else {
      page.style.overflow = this.savedOverflow;
      if (this.isHistoryEntry) {
        this.isHistoryEntry = false;
        history.back();
      }
    }
  }

  private watchPhoneChrome(host: HTMLElement) {
    window.addEventListener('popstate', () => {
      if (!this.isHistoryEntry) return;
      this.isHistoryEntry = false;
      this.actions.close();
    });
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', () =>
      host.style.setProperty('--viewport-height', `${viewport.height}px`),
    );
  }

  focus() {
    this.input.focus();
  }

  private bubbles(model: ViewModel): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    if (model.greeting) nodes.push(this.bubble('shop', model.greeting));
    if (model.hoursMessage) nodes.push(this.note(model.hoursMessage, 'hours'));
    const all = model.messages;
    all.forEach((message, index) => {
      if (message.card) {
        nodes.push(this.cards(message.card));
        return;
      }
      const before = all[index - 1];
      const after = all[index + 1];
      const joinsBefore = before !== undefined && !before.card && before.from === message.from;
      const joinsAfter = after !== undefined && !after.card && after.from === message.from;
      if (!joinsBefore && (index > 0 || model.greeting)) nodes.push(this.gap());
      const node = this.bubble(message.from, message.text);
      if (joinsBefore || (index === 0 && message.from === 'shop' && model.greeting))
        node.classList.add('joined');
      const photoUrl = message.photoUrl ?? message.imageUrl;
      if (photoUrl) {
        const image = document.createElement('img');
        image.src = photoUrl;
        image.alt = this.strings.photo;
        node.prepend(image);
      }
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
      if (message.status === 'failed') {
        nodes.push(this.meta(message.from, this.strings.failed, 'failed'));
        if (message.clientId) nodes.push(this.retryButton(message.clientId));
      } else if (!joinsAfter || index === model.lastSeenIndex)
        nodes.push(this.meta(message.from, this.caption(message, index === model.lastSeenIndex)));
    });
    if (model.isTyping) nodes.push(this.typing);
    return nodes;
  }

  // Time under the last bubble of a run; a visitor's own bubble says if it is still going or seen.
  private caption(message: ChatMessage, isSeen: boolean) {
    if (message.status === 'sending') return this.strings.sending;
    const at = Date.parse(message.createdAt);
    const time = Number.isNaN(at) ? '' : this.time.format(at);
    return isSeen ? [time, this.strings.seen].filter(Boolean).join(' · ') : time;
  }

  private retryButton(clientId: string) {
    const node = this.button('retry', this.strings.retry, RETRY_ICON);
    node.append(this.strings.retry);
    node.onclick = () => this.actions.retry(clientId);
    return node;
  }

  private gap() {
    const node = document.createElement('span');
    node.className = 'gap';
    return node;
  }

  private meta(from: ChatMessage['from'], text: string, extra = '') {
    const node = document.createElement('span');
    node.className = `meta ${from} ${extra}`.trim();
    node.textContent = text;
    return node;
  }

  // The card carries the product's facts, so the text saved beside it is not shown twice.
  private cards(card: NonNullable<ChatMessage['card']>) {
    const strip = document.createElement('div');
    strip.className = 'cards';
    for (const element of card.elements) {
      const node = document.createElement('div');
      node.className = 'card';
      if (element.imageUrl && /^https?:/i.test(element.imageUrl)) {
        const image = document.createElement('img');
        image.src = element.imageUrl;
        image.alt = element.title;
        node.append(image);
      }
      const title = document.createElement('div');
      title.className = 'card-title';
      title.textContent = element.title;
      const subtitle = document.createElement('div');
      subtitle.className = 'card-subtitle';
      subtitle.textContent = element.subtitle;
      node.append(title, subtitle);
      for (const button of element.buttons) {
        const control = this.cardButton(button);
        if (control) node.append(control);
      }
      strip.append(node);
    }
    return strip;
  }

  private cardButton(
    button: NonNullable<ChatMessage['card']>['elements'][number]['buttons'][number],
  ) {
    if (button.type === 'postback') {
      const action = this.button('card-button', button.title, button.title);
      action.onclick = () => this.actions.tapCardButton(button.title);
      return action;
    }
    // Only web links: a card button must never run script on the shop's page.
    if (!/^https?:/i.test(button.url)) return undefined;
    const link = document.createElement('a');
    link.className = 'card-button';
    link.href = button.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = button.title;
    return link;
  }

  private bubble(from: ChatMessage['from'], text: string) {
    const node = document.createElement('div');
    node.className = `bubble ${from}`;
    node.append(...linkify(text));
    return node;
  }

  private note(text: string, extra = '') {
    const node = document.createElement('div');
    node.className = `note ${extra}`.trim();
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
    this.growInput();
    this.sendButton.disabled = true;
    this.actions.send(text);
  }

  private growInput() {
    this.input.style.height = 'auto';
    this.input.style.height = `${Math.min(this.input.scrollHeight + 2, 120)}px`;
  }
}

// Web links in a message become links; everything else stays text, so a message can never become
// markup. Punctuation that ends a sentence is not part of the link.
function linkify(text: string): Array<Text | HTMLAnchorElement> {
  const parts: Array<Text | HTMLAnchorElement> = [];
  let from = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<]+/gi)) {
    const url = match[0].replace(/[.,;:!?)\]'"।]+$/, '');
    parts.push(document.createTextNode(text.slice(from, match.index)));
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = url;
    parts.push(link);
    from = match.index + url.length;
  }
  parts.push(document.createTextNode(text.slice(from)));
  return parts;
}
