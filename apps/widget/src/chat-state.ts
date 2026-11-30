import type { WebsiteChatMessage } from '@dakly/contracts/website-chat';

export type ChatMessage = {
  // Set once the server has the message; a message still sending has only a clientId.
  id?: string;
  clientId?: string;
  from: 'visitor' | 'shop';
  text: string;
  // A blob link to the photo this visitor just sent; it lives only in this window.
  photoUrl?: string;
  // The shop's photo and product card, as links and labels the server made for this visitor.
  imageUrl?: WebsiteChatMessage['imageUrl'];
  card?: WebsiteChatMessage['card'];
  createdAt: string;
  status: 'sending' | 'sent' | 'failed';
};

export type ServerMessage = WebsiteChatMessage;

// What the window shows. Messages come from three places (history, the socket or poll, and the
// visitor's own sends), so the same message can arrive twice; the id settles which is which.
// Messages the server has come first; the visitor's own waiting ones stay at the end.
const rank = (message: ChatMessage) => (message.id ? 0 : 1);

export class ChatState {
  readonly messages: ChatMessage[] = [];
  private seenAt = 0;

  get lastId(): string | undefined {
    return this.messages.findLast((message) => message.id)?.id;
  }

  // Returns true when the message is new to the window.
  receive(server: ServerMessage): boolean {
    if (this.messages.some((message) => message.id === server.id)) return false;
    // The visitor's own text comes back with its server id: it replaces the one still waiting.
    const own = this.messages.findIndex(
      (message) => !message.id && message.from === 'visitor' && message.text === server.text,
    );
    if (server.from === 'visitor' && own >= 0) {
      this.messages[own] = { ...this.messages[own]!, ...server, status: 'sent' };
      return false;
    }
    this.messages.push({ ...server, status: 'sent' });
    return true;
  }

  // Ids are UUID v7, so the server's order is the id order; our own waiting messages stay last.
  sort() {
    this.messages.sort((a, b) => rank(a) - rank(b) || (a.id ?? '').localeCompare(b.id ?? ''));
  }

  // True once the visitor has written and the shop (or its AI) has written back. The list order
  // is not used: the visitor's own waiting message sorts after the shop's reply.
  get hasShopReply(): boolean {
    return (
      this.messages.some((message) => message.from === 'visitor') &&
      this.messages.some((message) => message.from === 'shop')
    );
  }

  addOwn(clientId: string, text: string, now: Date, photoUrl?: string) {
    this.messages.push({
      clientId,
      from: 'visitor',
      text,
      photoUrl,
      createdAt: now.toISOString(),
      status: 'sending',
    });
  }

  mark(clientId: string, status: ChatMessage['status']) {
    const message = this.messages.find((item) => item.clientId === clientId && !item.id);
    if (message) message.status = status;
  }

  failedMessages() {
    return this.messages.filter((message) => message.status === 'failed' && message.clientId);
  }

  markSeen(at: string) {
    this.seenAt = Date.parse(at) || this.seenAt;
  }

  // The last visitor message the shop has read.
  get lastSeenIndex(): number {
    return this.messages.findLastIndex(
      (message) =>
        message.from === 'visitor' &&
        message.status === 'sent' &&
        Date.parse(message.createdAt) <= this.seenAt,
    );
  }
}
