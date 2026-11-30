import type { WebsiteChatSession } from '@dakly/contracts/website-chat';

export type Saved = {
  isAiLive: boolean;
  token: string;
  expiresAt: string;
  botCheckSiteKey: string | null;
  widget: WebsiteChatSession['widget'];
  savedAt: number;
};

// localStorage throws in private windows and when site data is blocked; the widget then works
// for this page view and forgets the visitor afterwards.
export class Storage {
  constructor(
    private readonly siteKey: string,
    private readonly backend: Pick<globalThis.Storage, 'getItem' | 'setItem'> | undefined = safe(),
  ) {}

  read(): Saved | undefined {
    try {
      const text = this.backend?.getItem(this.name);
      return text ? (JSON.parse(text) as Saved) : undefined;
    } catch {
      return undefined;
    }
  }

  write(saved: Saved) {
    try {
      this.backend?.setItem(this.name, JSON.stringify(saved));
    } catch {
      // Nothing to do: the next page view starts a new session.
    }
  }

  // Whether the visitor already gave a number or said no, so the ask never comes back.
  isPhoneDone(): boolean {
    try {
      return this.backend?.getItem(`${this.name}:phone`) === 'done';
    } catch {
      return false;
    }
  }

  markPhoneDone() {
    try {
      this.backend?.setItem(`${this.name}:phone`, 'done');
    } catch {
      // The ask may come back on the next page view; that is acceptable.
    }
  }

  // The details the shop's page last passed, so a page view that passes the same ones sends nothing.
  lastIdentity(): string | undefined {
    try {
      return this.backend?.getItem(`${this.name}:identity`) ?? undefined;
    } catch {
      return undefined;
    }
  }

  markIdentity(key: string) {
    try {
      this.backend?.setItem(`${this.name}:identity`, key);
    } catch {
      // The same details may be sent again on the next page view, which the server accepts.
    }
  }

  private get name() {
    return `dakly-chat:${this.siteKey}`;
  }
}

function safe(): globalThis.Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
