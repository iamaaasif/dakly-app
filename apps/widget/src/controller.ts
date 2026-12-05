import type {
  VisitorServerFrame,
  WebsiteChatIdentifyInput,
  WebsiteChatSession,
  WebsiteChatUploadInput,
} from '@dakly/contracts/website-chat';

import type { Api, ApiFailure } from './api';
import { ChatState } from './chat-state';
import { greetingForPage } from './page-greeting';
import type { Saved, Storage } from './storage';
import { PollTransport, SocketTransport, type Transport, type TransportState } from './transport';
import type { Banner, CallbackState, PhoneAsk, ViewModel } from './view';

// Settings and the token are reused for this long without asking the server; the window asks
// again when it opens after that.
const FRESH_MS = 60 * 60 * 1000;
// A token with less than a day left is replaced before it can end in the middle of a chat.
const TOKEN_MIN_LEFT_MS = 24 * 60 * 60 * 1000;

const PHOTO_TYPES: string[] = ['image/jpeg', 'image/png', 'image/webp'];
const isPhotoType = (type: string): type is WebsiteChatUploadInput['contentType'] =>
  PHOTO_TYPES.includes(type);
const PHOTO_MAX_BYTES = 5 * 1024 * 1024;

export type ControllerDeps = {
  api: Api;
  siteKey: string;
  storage: Storage;
  socketUrl: string;
  now: () => number;
  newId: () => string;
  language: 'en' | 'bn';
  // The page the visitor is on now, read when the window draws, so a page change is followed.
  pathname: () => string;
  solveBotCheck: () => Promise<string | undefined>;
  previewUrl: (file: Blob) => string;
  onChange: (model: ViewModel) => void;
};

export class Controller {
  readonly chat = new ChatState();
  session?: Saved;
  private isOpen = false;
  private isTyping = false;
  private typingTimer?: ReturnType<typeof setTimeout>;
  private banner: Banner = 'none';
  private transport?: Transport;
  private socket?: SocketTransport;
  private isOnline = true;
  private phone: PhoneAsk = 'none';
  private callback: CallbackState = 'closed';
  // Kept until the request is stored, so a retry after a dropped connection stores it once.
  private callbackId?: string;
  // Photos still waiting to go, so a failed one can be tried again without picking it again.
  private readonly photos = new Map<string, Blob>();
  // Details from the shop's page, held until the visitor has a chat for them to go to.
  private details?: WebsiteChatIdentifyInput;

  constructor(private readonly deps: ControllerDeps) {}

  // Loads the shop's look. A returning visitor's saved copy answers at once and costs no request.
  async init(): Promise<Saved | undefined> {
    const saved = this.deps.storage.read();
    if (saved && this.isUsable(saved)) {
      this.session = saved;
      this.deps.api.token = saved.token;
      return saved;
    }
    return this.refreshSession();
  }

  async open() {
    this.isOpen = true;
    this.emit();
    if (this.session && this.deps.now() - this.session.savedAt > FRESH_MS)
      await this.refreshSession();
    if (!this.session) await this.refreshSession();
    if (!this.session) return this.setBanner('ended');
    await this.loadHistory();
    this.startTransport();
    await this.sendDetails();
  }

  close() {
    this.isOpen = false;
    this.stopTransport();
    this.emit();
  }

  // The tab went to the background or came back. A hidden tab holds no socket.
  setVisible(isVisible: boolean) {
    if (!this.isOpen) return;
    if (isVisible) void this.loadHistory().then(() => this.startTransport());
    else this.stopTransport();
  }

  setOnline(isOnline: boolean) {
    this.isOnline = isOnline;
    if (isOnline) {
      this.socket?.reconnectNow();
      for (const message of this.chat.failedMessages())
        void this.deliver(message.clientId!, message.text);
    }
    this.setBanner(isOnline ? 'none' : 'offline');
  }

  async send(text: string) {
    if (this.callback === 'thanks') this.callback = 'closed';
    const clientId = this.deps.newId();
    this.chat.addOwn(clientId, text, new Date(this.deps.now()));
    this.emit();
    await this.deliver(clientId, text);
  }

  // The shop's page knows who the visitor is. The server has no profile before the first message,
  // so the details wait until the chat has one.
  async identify(details: WebsiteChatIdentifyInput) {
    this.details = details;
    await this.sendDetails();
  }

  private async sendDetails() {
    const details = this.details;
    if (!details || !this.chat.messages.some(({ status }) => status === 'sent')) return;
    const key = JSON.stringify(details);
    this.details = undefined;
    if (this.deps.storage.lastIdentity() === key) return;
    const result = await this.deps.api.identify(details);
    if (result.ok) this.deps.storage.markIdentity(key);
    // A refusal for the shape or the page will not change on a retry; a dropped connection may.
    else if (result.failure.kind !== 'invalid' && result.failure.kind !== 'forbidden')
      this.details ??= details;
  }

  // A photo the visitor chose. A wrong type or size is refused here with a message, before any
  // request; the server checks again.
  async sendPhoto(file: Blob) {
    if (!isPhotoType(file.type) || file.size < 1 || file.size > PHOTO_MAX_BYTES)
      return this.setBanner('photoRefused');
    const clientId = this.deps.newId();
    this.chat.addOwn(clientId, '', new Date(this.deps.now()), this.deps.previewUrl(file));
    this.photos.set(clientId, file);
    this.emit();
    await this.deliver(clientId, '');
  }

  async savePhone(phone: string) {
    const result = await this.deps.api.savePhone(phone);
    if (result.ok) {
      this.deps.storage.markPhoneDone();
      this.phone = 'thanks';
    } else if (result.failure.kind === 'invalid') {
      this.phone = 'invalid';
    } else {
      // A dropped connection or a limit is not the visitor's mistake, so the number is not called wrong.
      this.setBanner(this.bannerFor(result.failure));
      return;
    }
    this.emit();
  }

  openCallback() {
    this.callback = 'form';
    this.emit();
  }

  closeCallback() {
    this.callback = 'closed';
    this.emit();
  }

  async requestCallback(
    phone: string,
    note: string,
    attempt: { botCheckToken?: string; refreshed?: boolean } = {},
  ): Promise<void> {
    this.callbackId ??= this.deps.newId();
    const result = await this.deps.api.requestCallback({
      clientMessageId: this.callbackId,
      phone,
      note,
      language: this.deps.language,
      botCheckToken: attempt.botCheckToken,
    });
    if (result.ok) {
      this.callbackId = undefined;
      this.callback = 'thanks';
      this.deps.storage.markPhoneDone();
      await this.loadHistory();
      return this.emit();
    }
    return this.onCallbackFailure(phone, note, result.failure, attempt);
  }

  private async onCallbackFailure(
    phone: string,
    note: string,
    failure: ApiFailure,
    attempt: { botCheckToken?: string; refreshed?: boolean },
  ): Promise<void> {
    if (failure.kind === 'unauthorized' && !attempt.refreshed && (await this.refreshSession()))
      return this.requestCallback(phone, note, { refreshed: true });
    if (failure.kind === 'bot_check' && !attempt.botCheckToken) {
      const botCheckToken = await this.botCheckToken();
      if (botCheckToken) return this.requestCallback(phone, note, { botCheckToken });
    }
    if (failure.kind === 'invalid') {
      this.callback = 'invalid';
      return this.emit();
    }
    this.setBanner(this.bannerFor(failure));
  }

  skipPhone() {
    this.deps.storage.markPhoneDone();
    this.phone = 'none';
    this.emit();
  }

  retry(clientId: string) {
    const message = this.chat.messages.find((item) => item.clientId === clientId && !item.id);
    if (!message) return;
    message.status = 'sending';
    this.emit();
    return this.deliver(clientId, message.text);
  }

  private async deliver(clientId: string, text: string, botCheckToken?: string): Promise<void> {
    const uploadIds = await this.uploadIdsFor(clientId);
    if (!uploadIds) return this.failPhoto(clientId);
    const result = await this.deps.api.send({
      clientMessageId: clientId,
      text,
      uploadIds,
      botCheckToken,
    });
    if (result.ok) {
      this.photos.delete(clientId);
      this.chat.mark(clientId, 'sent');
      if (this.banner === 'bot_check' || this.banner === 'rate_limited') this.banner = 'none';
      this.emit();
      return this.sendDetails();
    }
    return this.onSendFailure(clientId, text, result.failure, botCheckToken);
  }

  private async onSendFailure(
    clientId: string,
    text: string,
    failure: ApiFailure,
    botCheckToken?: string,
  ): Promise<void> {
    if (failure.kind === 'unauthorized' && (await this.refreshSession()))
      return this.deliver(clientId, text);
    const token =
      failure.kind === 'bot_check' && !botCheckToken ? await this.botCheckToken() : undefined;
    if (token) return this.deliver(clientId, text, token);
    this.chat.mark(clientId, 'failed');
    this.setBanner(this.bannerFor(failure));
  }

  // No photo means no upload ids; a photo that cannot be uploaded gives undefined.
  private async uploadIdsFor(clientId: string): Promise<string[] | undefined> {
    const photo = this.photos.get(clientId);
    if (!photo) return [];
    const uploadId = await this.upload(photo, clientId);
    return uploadId ? [uploadId] : undefined;
  }

  // The same upload id is kept across a retry of the send itself, so the photo is stored once.
  private readonly uploaded = new Map<string, string>();

  private async upload(photo: Blob, clientId: string): Promise<string | undefined> {
    const known = this.uploaded.get(clientId);
    if (known) return known;
    if (!isPhotoType(photo.type)) return undefined;
    const declared = { contentType: photo.type, sizeBytes: photo.size };
    let slot = await this.deps.api.uploadSlot(declared);
    // A visitor past the free photos is asked for the bot check once, then the same request goes again.
    if (!slot.ok && slot.failure.kind === 'bot_check') {
      const botCheckToken = await this.botCheckToken();
      if (botCheckToken) slot = await this.deps.api.uploadSlot({ ...declared, botCheckToken });
    }
    if (!slot.ok) return undefined;
    if (!(await this.deps.api.putPhoto(slot.value.uploadUrl, photo))) return undefined;
    this.uploaded.set(clientId, slot.value.uploadId);
    return slot.value.uploadId;
  }

  private failPhoto(clientId: string) {
    this.chat.mark(clientId, 'failed');
    this.setBanner(this.isOnline ? 'photoFailed' : 'offline');
  }

  private botCheckToken() {
    const siteKey = this.session?.botCheckSiteKey;
    return siteKey ? this.deps.solveBotCheck() : undefined;
  }

  private bannerFor({ kind }: ApiFailure): Banner {
    if (kind === 'bot_check') return 'bot_check';
    if (kind === 'rate_limited') return 'rate_limited';
    if (kind === 'forbidden') return 'ended';
    return this.isOnline ? 'none' : 'offline';
  }

  private isUsable(saved: Saved) {
    return Date.parse(saved.expiresAt) - this.deps.now() > TOKEN_MIN_LEFT_MS;
  }

  private async refreshSession(): Promise<Saved | undefined> {
    const result = await this.deps.api.startSession(this.deps.siteKey, this.session?.token);
    if (!result.ok) return undefined;
    this.session = this.save(result.value);
    return this.session;
  }

  private save(session: WebsiteChatSession): Saved {
    const saved: Saved = {
      token: session.visitorToken,
      expiresAt: session.expiresAt,
      botCheckSiteKey: session.botCheckSiteKey,
      widget: session.widget,
      isAiLive: session.isAiLive,
      savedAt: this.deps.now(),
    };
    this.deps.api.token = saved.token;
    this.deps.storage.write(saved);
    return saved;
  }

  private async loadHistory(): Promise<void> {
    const result = await this.deps.api.history(this.chat.lastId);
    if (!result.ok) {
      if (result.failure.kind === 'unauthorized' && (await this.refreshSession()))
        return this.loadHistory();
      return this.setBanner(this.bannerFor(result.failure));
    }
    for (const message of result.value.messages) this.chat.receive(message);
    this.chat.sort();
    this.emit();
  }

  private startTransport() {
    this.stopTransport();
    const handlers = {
      frame: (frame: VisitorServerFrame) => this.handle(frame),
      state: (state: TransportState) => this.onTransport(state),
      lastId: () => this.chat.lastId,
    };
    const poll = new PollTransport(
      this.deps.api,
      handlers,
      () => void this.refreshSession().then(() => this.startTransport()),
      () => this.tryNetworkSocket(),
    );
    this.socket = new SocketTransport(
      () => this.deps.socketUrl,
      () => this.session?.token,
      handlers,
      () => {
        this.socket?.stop();
        this.transport = poll;
        poll.start();
      },
    );
    this.transport = this.socket;
    this.socket.start();
  }

  // While polling, one socket try; if it opens, the poll ends.
  private tryNetworkSocket() {
    this.startTransport();
  }

  private stopTransport() {
    this.transport?.stop();
    this.socket?.stop();
    this.transport = undefined;
  }

  private handle(frame: VisitorServerFrame) {
    if (frame.type === 'message') {
      this.chat.receive(frame.data);
      this.chat.sort();
      this.setTyping(false);
    } else if (frame.type === 'typing') this.setTyping(frame.data.isTyping);
    else if (frame.type === 'seen') this.chat.markSeen(frame.data.seenAt);
    this.emit();
  }

  private onTransport(state: TransportState) {
    if (state === 'ended') return this.setBanner('ended');
    if (!this.isOnline) return;
    if (state === 'live') this.setBanner('none');
    else if (state === 'down') this.setBanner('reconnecting');
  }

  // The shop's typing line clears by itself, so a lost "stopped" frame cannot leave it stuck.
  private setTyping(isTyping: boolean) {
    clearTimeout(this.typingTimer);
    this.isTyping = isTyping;
    if (isTyping) this.typingTimer = setTimeout(() => this.setTyping(false), 10_000);
    this.emit();
  }

  private setBanner(banner: Banner) {
    this.banner = banner;
    this.emit();
  }

  // Asked once, and only after the shop's first reply. A visitor who saved or said no is not asked
  // again, on this page or the next.
  private phoneAsk(): PhoneAsk {
    if (this.phone !== 'none') return this.phone;
    return this.chat.hasShopReply && !this.deps.storage.isPhoneDone() ? 'ask' : 'none';
  }

  private emit() {
    this.deps.onChange({
      phone: this.phoneAsk(),
      callback: this.callback,
      isOpen: this.isOpen,
      messages: this.chat.messages,
      greeting: this.session ? greetingForPage(this.session.widget, this.deps.pathname()) : '',
      // Said only when nobody will answer; with the AI on, "we are closed" would be untrue.
      hoursMessage:
        this.session?.isAiLive === false ? (this.session.widget.hoursMessage ?? '') : '',
      lastSeenIndex: this.chat.lastSeenIndex,
      isTyping: this.isTyping,
      isAiLive: this.session?.isAiLive ?? false,
      banner: this.banner,
    });
  }
}
