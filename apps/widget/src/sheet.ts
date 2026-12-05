function isPhone() {
  return typeof matchMedia === 'function' && matchMedia('(max-width: 600px)').matches;
}

// How the open chat behaves on the shop's page. Keyboard focus stays inside the window. On a
// phone the chat is a full-screen sheet: the page behind it stops scrolling, the sheet follows the
// visible area when the keyboard opens, and the back button closes it.
export class Sheet {
  private savedOverflow = '';
  private isHistoryEntry = false;

  constructor(
    host: HTMLElement,
    private readonly panel: HTMLElement,
    root: ShadowRoot,
    private readonly close: () => void,
  ) {
    panel.onkeydown = (event) => this.onKey(event, root);
    window.addEventListener('popstate', () => {
      if (!this.isHistoryEntry) return;
      this.isHistoryEntry = false;
      this.close();
    });
    const viewport = window.visualViewport;
    viewport?.addEventListener('resize', () =>
      host.style.setProperty('--viewport-height', `${viewport.height}px`),
    );
  }

  setOpen(isOpen: boolean) {
    if (!isPhone()) return;
    const page = document.documentElement;
    if (isOpen) {
      this.savedOverflow = page.style.overflow;
      page.style.overflow = 'hidden';
      history.pushState({ daklyChat: true }, '');
      this.isHistoryEntry = true;
      return;
    }
    page.style.overflow = this.savedOverflow;
    if (!this.isHistoryEntry) return;
    this.isHistoryEntry = false;
    history.back();
  }

  private onKey(event: KeyboardEvent, root: ShadowRoot) {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.close();
    } else if (event.key === 'Tab') this.keepFocusInside(event, root);
  }

  private keepFocusInside(event: KeyboardEvent, root: ShadowRoot) {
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
    const isAtEdge = root.activeElement === (event.shiftKey ? first : last);
    if (!isAtEdge) return;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}
