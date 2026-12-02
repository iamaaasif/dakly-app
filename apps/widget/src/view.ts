import type { ChatMessage } from './chat-state';
import { readableOn } from './contrast';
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
    const callback = this.button('call', strings.callback, CALL_ICON);
    callback.onclick = actions.openCallback;
    const buttons = document.createElement('div');
    buttons.append(callback, close);
    header.append(title, buttons);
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
    const form = this.buildForm(strings, actions);
    this.phoneBox = this.buildPhoneBox(strings, actions);
    this.callbackBox = this.buildCallbackBox(strings, actions);
    this.panel.append(
      header,
      this.list,
      this.callbackBox,
      this.phoneBox,
      this.typing,
      this.banner,
      form,
    );
    root.append(style, this.launcher, this.panel);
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
    this.input = document.createElement('textarea');
    this.input.rows = 1;
    this.input.placeholder = strings.placeholder;
    this.input.setAttribute('aria-label', strings.placeholder);
    this.input.maxLength = 2000;
    this.sendButton = this.button('send', strings.send, strings.send);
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
    this.launcher.hidden = model.isOpen;
    this.panel.hidden = !model.isOpen;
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
    if (model.hoursMessage) nodes.push(this.note(model.hoursMessage, 'hours'));
    model.messages.forEach((message, index) => {
      if (message.card) {
        nodes.push(this.cards(message.card));
        return;
      }
      const node = this.bubble(message.from, message.text);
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
      if (message.status === 'failed') nodes.push(this.note(this.strings.failed));
      else if (index === model.lastSeenIndex) nodes.push(this.note(this.strings.seen));
    });
    return nodes;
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
    node.textContent = text;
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
    this.actions.send(text);
  }
}
