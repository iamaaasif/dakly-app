import type { ChatMessage } from './chat-state';
import { readableOn, readableOnWhite } from './contrast';
import { ATTACH_ICON, CALL_ICON, CHAT_ICON, CLOSE_ICON, SEND_ICON, makeButton } from './dom';
import { Sheet } from './sheet';
import type { Strings } from './strings';
import { styles } from './styles';
import { Transcript } from './transcript';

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

const bannerKey = {
  offline: 'offline',
  reconnecting: 'reconnecting',
  ended: 'ended',
  bot_check: 'botCheck',
  rate_limited: 'rateLimited',
  photoRefused: 'photoRefused',
  photoFailed: 'photoFailed',
} as const;

// Plain DOM, and message text only ever goes in through textContent, so a message can never
// become markup on the shop's page.
export class View {
  private launcher!: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly list: HTMLElement;
  private typing!: HTMLElement;
  private typingLabel!: HTMLElement;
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
  private badge!: HTMLElement;
  private nudge!: HTMLElement;
  private nudgeText!: HTMLButtonElement;
  private status!: HTMLElement;
  private readonly sheet: Sheet;
  private readonly transcript: Transcript;
  private isBlocked = false;
  private lastRendered = 0;
  private wasOpen = false;
  private nudgeTimer?: ReturnType<typeof setTimeout>;
  private nudgeDone = false;

  constructor(
    host: HTMLElement,
    private readonly strings: Strings,
    brand: { color: string; position: 'left' | 'right'; locale: string },
    private readonly actions: ViewActions,
  ) {
    host.dataset.position = brand.position;
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = styles;
    host.style.setProperty('--brand', brand.color);
    host.style.setProperty('--on-brand', readableOn(brand.color));
    host.style.setProperty('--brand-text', readableOnWhite(brand.color));
    this.transcript = new Transcript(strings, brand.locale, actions);
    this.buildLauncher(strings, actions);
    this.panel = document.createElement('section');
    this.panel.className = 'panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-labelledby', 'dakly-title');
    this.panel.inert = true;
    this.list = document.createElement('div');
    this.list.className = 'messages';
    this.list.setAttribute('role', 'log');
    this.list.setAttribute('aria-live', 'polite');
    this.buildTyping();
    this.banner = document.createElement('div');
    this.banner.className = 'banner';
    this.banner.hidden = true;
    this.banner.setAttribute('role', 'status');
    this.phoneBox = this.buildPhoneBox(strings, actions);
    this.callbackBox = this.buildCallbackBox(strings, actions);
    this.panel.append(
      this.buildHeader(strings, actions),
      this.list,
      this.callbackBox,
      this.phoneBox,
      this.banner,
      this.buildForm(strings, actions),
    );
    root.append(style, this.nudge, this.launcher, this.panel);
    this.sheet = new Sheet(host, this.panel, root, actions.close);
  }

  private buildLauncher(strings: Strings, actions: ViewActions) {
    this.launcher = makeButton('launcher', strings.open, CHAT_ICON);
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
    this.nudgeText = makeButton('nudge-text', strings.open, '');
    this.nudgeText.removeAttribute('aria-label');
    this.nudgeText.onclick = actions.open;
    const dismiss = makeButton('nudge-close', strings.close, CLOSE_ICON);
    dismiss.onclick = () => this.hideNudge(true);
    this.nudge.append(this.nudgeText, dismiss);
  }

  private buildHeader(strings: Strings, actions: ViewActions) {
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
    const close = makeButton('close', strings.close, CLOSE_ICON);
    close.onclick = actions.close;
    const callback = makeButton('call', strings.callback, CALL_ICON);
    callback.onclick = actions.openCallback;
    const buttons = document.createElement('div');
    buttons.className = 'buttons';
    buttons.append(callback, close);
    header.append(avatar, heading, buttons);
    return header;
  }

  private buildTyping() {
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
    const save = makeButton('save', strings.phoneSave, strings.phoneSave);
    save.type = 'submit';
    const skip = makeButton('skip', strings.phoneSkip, strings.phoneSkip);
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
    const send = makeButton('save', strings.callbackSend, strings.callbackSend);
    send.type = 'submit';
    const cancel = makeButton('skip', strings.callbackCancel, strings.callbackCancel);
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
    this.sendButton = makeButton('send', strings.send, SEND_ICON);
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
    const attach = makeButton('attach', strings.attach, ATTACH_ICON);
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
    // The green dot only goes with the AI, which is always there; a team may be away.
    this.status.classList.toggle('live', model.isAiLive);
    this.status.textContent = model.isAiLive ? this.strings.statusAi : this.strings.statusTeam;
    this.showNudge(model);
    this.renderForms(model);
    this.typingLabel.textContent = model.isTyping ? this.strings.typing : '';
    this.isBlocked = model.banner === 'ended';
    this.sendButton.disabled = this.isBlocked || !this.input.value.trim();
    if (this.wasOpen && !model.isOpen) this.launcher.focus();
    if (model.isOpen !== this.wasOpen) this.sheet.setOpen(model.isOpen);
    this.wasOpen = model.isOpen;
    if (model.isOpen) this.renderList(model);
  }

  private renderForms(model: ViewModel) {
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
  }

  private renderList(model: ViewModel) {
    const isNearBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80;
    this.list.replaceChildren(...this.transcript.build(model, this.typing));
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

  focus() {
    this.input.focus();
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
