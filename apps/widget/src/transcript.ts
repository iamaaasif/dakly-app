import type { ChatMessage } from './chat-state';
import { RETRY_ICON, makeButton } from './dom';
import type { Strings } from './strings';

type Card = NonNullable<ChatMessage['card']>;

export type TranscriptModel = {
  messages: ChatMessage[];
  greeting: string;
  hoursMessage: string;
  lastSeenIndex: number;
  isTyping: boolean;
};

type TranscriptActions = {
  retry: (clientId: string) => void;
  tapCardButton: (title: string) => void;
};

// Draws the messages of the chat. Message text only ever goes in through text nodes, so a message
// can never become markup on the shop's page.
export class Transcript {
  private readonly time: Intl.DateTimeFormat;

  constructor(
    private readonly strings: Strings,
    locale: string,
    private readonly actions: TranscriptActions,
  ) {
    this.time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' });
  }

  build(model: TranscriptModel, typing: HTMLElement): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    if (model.greeting) nodes.push(this.bubble('shop', model.greeting));
    if (model.hoursMessage) nodes.push(this.note(model.hoursMessage, 'hours'));
    model.messages.forEach((message, index) => {
      if (message.card) nodes.push(this.cards(message.card));
      else nodes.push(...this.message(model, index));
    });
    if (model.isTyping) nodes.push(typing);
    return nodes;
  }

  // One message with the space before it and the line under it. A run from one side shares a
  // single line, and its bubbles are drawn close together.
  private message(model: TranscriptModel, index: number): HTMLElement[] {
    const message = model.messages[index]!;
    const joinsBefore = joins(model.messages[index - 1], message);
    const nodes: HTMLElement[] = [];
    if (!joinsBefore && (index > 0 || model.greeting)) nodes.push(this.gap());
    const node = this.messageBubble(message);
    if (joinsBefore || (index === 0 && message.from === 'shop' && model.greeting))
      node.classList.add('joined');
    nodes.push(node, ...this.under(model, index));
    return nodes;
  }

  private under(model: TranscriptModel, index: number): HTMLElement[] {
    const message = model.messages[index]!;
    if (message.status === 'failed') {
      const failed = this.meta(message.from, this.strings.failed, 'failed');
      return message.clientId ? [failed, this.retryButton(message.clientId)] : [failed];
    }
    const isSeen = index === model.lastSeenIndex;
    if (joins(message, model.messages[index + 1]) && !isSeen) return [];
    return [this.meta(message.from, this.caption(message, isSeen))];
  }

  private messageBubble(message: ChatMessage) {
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
      const clientId = message.clientId;
      node.classList.add('failed');
      node.setAttribute('role', 'button');
      node.tabIndex = 0;
      node.title = this.strings.failed;
      node.onclick = () => this.actions.retry(clientId);
      node.onkeydown = (event) =>
        event.key === 'Enter' ? this.actions.retry(clientId) : undefined;
    }
    return node;
  }

  // Time under the last bubble of a run; a visitor's own bubble says if it is still going or seen.
  private caption(message: ChatMessage, isSeen: boolean) {
    if (message.status === 'sending') return this.strings.sending;
    const at = Date.parse(message.createdAt);
    const time = Number.isNaN(at) ? '' : this.time.format(at);
    return isSeen ? [time, this.strings.seen].filter(Boolean).join(' · ') : time;
  }

  private retryButton(clientId: string) {
    const node = makeButton('retry', this.strings.retry, RETRY_ICON);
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
  private cards(card: Card) {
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

  private cardButton(button: Card['elements'][number]['buttons'][number]) {
    if (button.type === 'postback') {
      const action = makeButton('card-button', button.title, button.title);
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
}

function joins(first: ChatMessage | undefined, second: ChatMessage | undefined) {
  return (
    first !== undefined &&
    second !== undefined &&
    !first.card &&
    !second.card &&
    first.from === second.from
  );
}

// Web links in a message become links; everything else stays text. Punctuation that ends a
// sentence is not part of the link.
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
