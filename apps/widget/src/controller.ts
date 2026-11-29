import type { VisitorServerFrame, WebsiteChatSession } from '@dakly/contracts/website-chat';

import type { Api, ApiFailure } from './api';
import { ChatState } from './chat-state';
import type { Saved, Storage } from './storage';
import { PollTransport, SocketTransport, type Transport, type TransportState } from './transport';
import type { Banner, ViewModel } from './view';

// Settings and the token are reused for this long without asking the server; the window asks
// again when it opens after that.
const FRESH_MS = 60 * 60 * 1000;
// A token with less than a day left is replaced before it can end in the middle of a chat.
const TOKEN_MIN_LEFT_MS = 24 * 60 * 60 * 1000;

export type ControllerDeps = {
  api: Api;
  siteKey: string;
  storage: Storage;
  socketUrl: string;
  now: () => number;
  newId: () => string;
  solveBotCheck: (siteKey: string) => Promise<string | undefined>;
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
    const clientId = this.deps.newId();
    this.chat.addOwn(clientId, text, new Date(this.deps.now()));
    this.emit();
    await this.deliver(clientId, text);
  }

  retry(clientId: string) {
    const message = this.chat.messages.find((item) => item.clientId === clientId && !item.id);
    if (!message) return;
    message.status = 'sending';
    this.emit();
    return this.deliver(clientId, message.text);
  }

  private async deliver(clientId: string, text: string, botCheckToken?: string): Promise<void> {
    const result = await this.deps.api.send({ clientMessageId: clientId, text, botCheckToken });
    if (result.ok) {
      this.chat.mark(clientId, 'sent');
      if (this.banner === 'bot_check' || this.banner === 'rate_limited') this.banner = 'none';
      return this.emit();
    }
    const { kind } = result.failure;
    if (kind === 'unauthorized' && (await this.refreshSession()))
      return this.deliver(clientId, text);
    const token = kind === 'bot_check' && !botCheckToken ? await this.botCheckToken() : undefined;
    if (token) return this.deliver(clientId, text, token);
    this.chat.mark(clientId, 'failed');
    this.setBanner(this.bannerFor(result.failure));
  }

  private botCheckToken() {
    const siteKey = this.session?.botCheckSiteKey;
    return siteKey ? this.deps.solveBotCheck(siteKey) : undefined;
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

  private emit() {
    this.deps.onChange({
      isOpen: this.isOpen,
      messages: this.chat.messages,
      greeting: this.session?.widget.greeting ?? '',
      lastSeenIndex: this.chat.lastSeenIndex,
      isTyping: this.isTyping,
      banner: this.banner,
    });
  }
}
