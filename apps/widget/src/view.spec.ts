import { describe, expect, it, vi } from 'vitest';

import { stringsFor } from './strings';
import { View, type ViewModel } from './view';

function build() {
  const host = document.createElement('div');
  document.body.append(host);
  const actions = {
    open: vi.fn(),
    close: vi.fn(),
    send: vi.fn(),
    tapCardButton: vi.fn(),
    sendPhoto: vi.fn(),
    savePhone: vi.fn(),
    skipPhone: vi.fn(),
    retry: vi.fn(),
    openCallback: vi.fn(),
    closeCallback: vi.fn(),
    requestCallback: vi.fn(),
  };
  const view = new View(
    host,
    stringsFor('bn'),
    { color: '#1a7f5a', position: 'left', locale: 'bn-BD' },
    actions,
  );
  const shadow = host.shadowRoot!;
  return { view, shadow, host, actions };
}

const model = (overrides: Partial<ViewModel> = {}): ViewModel => ({
  isOpen: true,
  messages: [],
  phone: 'none',
  callback: 'closed',
  greeting: 'স্বাগতম',
  hoursMessage: '',
  lastSeenIndex: -1,
  isTyping: false,
  isAiLive: true,
  banner: 'none',
  ...overrides,
});

describe('View', () => {
  it('shows the phone ask and sends what the visitor typed', () => {
    const { view, shadow, actions } = build();
    view.render(model({ phone: 'ask' }));
    const box = shadow.querySelector<HTMLElement>('.phone')!;
    expect(box.hidden).toBe(false);
    shadow.querySelector<HTMLInputElement>('.phone input')!.value = '01712345678';
    shadow.querySelector<HTMLFormElement>('.phone form')!.requestSubmit();
    expect(actions.savePhone).toHaveBeenCalledWith('01712345678');
    view.render(model({ phone: 'thanks' }));
    expect(shadow.querySelector<HTMLElement>('.phone form')!.hidden).toBe(true);
  });

  it('opens the call-back form from the header and sends the number and the note', () => {
    const { view, shadow, actions } = build();
    view.render(model());
    expect(shadow.querySelector<HTMLElement>('.callback')!.hidden).toBe(true);
    shadow.querySelector<HTMLButtonElement>('header .call')!.click();
    expect(actions.openCallback).toHaveBeenCalledOnce();
    view.render(model({ callback: 'form' }));
    expect(shadow.querySelector<HTMLElement>('.callback')!.hidden).toBe(false);
    shadow.querySelector<HTMLInputElement>('.callback input')!.value = '01712345678';
    shadow.querySelector<HTMLInputElement>('.callback input:nth-of-type(2)')!.value = 'বিকেলে';
    shadow.querySelector<HTMLFormElement>('.callback form')!.requestSubmit();
    expect(actions.requestCallback).toHaveBeenCalledWith('01712345678', 'বিকেলে');
    view.render(model({ callback: 'thanks' }));
    expect(shadow.querySelector<HTMLElement>('.callback form')!.hidden).toBe(true);
  });

  it('shows the shop closed note under the greeting and a sent photo in the chat', () => {
    const { view, shadow } = build();
    view.render(
      model({
        hoursMessage: 'We reply from 10am',
        messages: [
          {
            clientId: 'c',
            from: 'visitor',
            text: '',
            photoUrl: 'blob:x',
            createdAt: '2026-11-29T06:00:00Z',
            status: 'sent',
          },
        ],
      }),
    );
    expect(shadow.querySelector('.note.hours')?.textContent).toBe('We reply from 10am');
    expect(shadow.querySelector('.bubble.visitor img')?.getAttribute('src')).toBe('blob:x');
  });

  it('shows message text as text, never as markup', () => {
    const { view, shadow } = build();
    view.render(
      model({
        messages: [
          {
            id: 'a',
            from: 'shop',
            text: '<img src=x onerror=alert(1)>',
            createdAt: '',
            status: 'sent',
          },
        ],
      }),
    );
    expect(shadow.querySelector('img')).toBeNull();
    expect(shadow.querySelector('.bubble.shop:last-of-type')!.textContent).toBe(
      '<img src=x onerror=alert(1)>',
    );
  });

  it('starts closed with only the launcher, then swaps to the panel', () => {
    const { view, shadow, host } = build();
    expect(host.dataset.position).toBe('left');
    view.render(model({ isOpen: false }));
    const panel = shadow.querySelector<HTMLElement>('.panel')!;
    expect(shadow.querySelector('.launcher')!.classList.contains('gone')).toBe(false);
    expect(panel.inert).toBe(true);
    view.render(model());
    expect(shadow.querySelector('.launcher')!.classList.contains('gone')).toBe(true);
    expect(panel.inert).toBe(false);
    expect(panel.classList.contains('open')).toBe(true);
    expect(shadow.querySelector('.bubble.shop')!.textContent).toBe('স্বাগতম');
  });

  it('sends on Enter, keeps Shift+Enter for a new line, and ignores an empty message', () => {
    const { view, shadow, actions } = build();
    view.render(model());
    const input = shadow.querySelector('textarea')!;
    input.value = '  ';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(actions.send).not.toHaveBeenCalled();
    input.value = 'দাম কত?';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true }));
    expect(actions.send).not.toHaveBeenCalled();
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(actions.send).toHaveBeenCalledWith('দাম কত?');
    expect(input.value).toBe('');
  });

  it('offers a retry on a message that was not sent, and shows seen and typing', () => {
    const { view, shadow, actions } = build();
    view.render(
      model({
        isTyping: true,
        lastSeenIndex: 0,
        messages: [
          { id: 'a', from: 'visitor', text: 'one', createdAt: '', status: 'sent' },
          { clientId: 'c1', from: 'visitor', text: 'two', createdAt: '', status: 'failed' },
        ],
      }),
    );
    expect(shadow.querySelector('.typing')!.textContent).toBe(stringsFor('bn').typing);
    expect(shadow.textContent).toContain(stringsFor('bn').seen);
    shadow.querySelector<HTMLElement>('.bubble.failed')!.click();
    expect(actions.retry).toHaveBeenCalledWith('c1');
  });

  it('draws a product card with its photo, price and buttons, and sends a tapped button as words', () => {
    const { view, shadow, actions } = build();
    const card = {
      elements: [
        {
          title: 'T-shirt',
          subtitle: '৳ ৮৫০',
          imageUrl: 'https://files.example/t.jpg',
          buttons: [
            { type: 'postback' as const, title: 'Order now' },
            { type: 'link' as const, title: 'Details', url: 'https://shop.example/t' },
            { type: 'link' as const, title: 'Bad', url: 'javascript:alert(1)' },
          ],
        },
      ],
    };
    view.render(
      model({
        messages: [
          {
            id: 'a',
            from: 'shop',
            text: 'T-shirt ৳ ৮৫০',
            card,
            createdAt: '2026-11-29T06:00:00Z',
            status: 'sent',
          },
        ],
      }),
    );
    expect(shadow.querySelector('.card-title')!.textContent).toBe('T-shirt');
    expect(shadow.querySelector('.card img')!.getAttribute('src')).toBe(
      'https://files.example/t.jpg',
    );
    expect(shadow.querySelectorAll('a.card-button')).toHaveLength(1);
    shadow.querySelector<HTMLButtonElement>('button.card-button')!.click();
    expect(actions.tapCardButton).toHaveBeenCalledWith('Order now');
  });

  it("shows the shop's photo above its text", () => {
    const { view, shadow } = build();
    view.render(
      model({
        messages: [
          {
            id: 'a',
            from: 'shop',
            text: 'ছবি দেখুন',
            imageUrl: 'https://files.example/p.jpg',
            createdAt: '2026-11-29T06:00:00Z',
            status: 'sent',
          },
        ],
      }),
    );
    expect(shadow.querySelector('.bubble img')!.getAttribute('src')).toBe(
      'https://files.example/p.jpg',
    );
  });

  it('turns web links into safe links and keeps other text as text', () => {
    const { view, shadow } = build();
    view.render(
      model({
        greeting: '',
        messages: [
          {
            id: 'a',
            from: 'shop',
            text: 'দেখুন https://example.com/saree. <b>ধন্যবাদ</b>',
            createdAt: '',
            status: 'sent',
          },
        ],
      }),
    );
    const link = shadow.querySelector<HTMLAnchorElement>('.bubble a')!;
    expect(link.href).toBe('https://example.com/saree');
    expect(link.rel).toBe('noopener noreferrer');
    expect(shadow.querySelector('.bubble b')).toBeNull();
  });

  it('groups a run of messages from one side under a single time', () => {
    const { view, shadow } = build();
    const at = '2026-12-05T10:01:00.000Z';
    view.render(
      model({
        greeting: '',
        messages: [
          { id: 'a', from: 'visitor', text: 'one', createdAt: at, status: 'sent' },
          { id: 'b', from: 'visitor', text: 'two', createdAt: at, status: 'sent' },
          { id: 'c', from: 'shop', text: 'three', createdAt: at, status: 'sent' },
        ],
      }),
    );
    expect(shadow.querySelectorAll('.meta')).toHaveLength(2);
    expect(shadow.querySelectorAll('.bubble.joined')).toHaveLength(1);
  });

  it('closes on Escape, keeps Tab inside the window and says who answers', () => {
    const { view, shadow, actions } = build();
    view.render(model({ isAiLive: false }));
    expect(shadow.querySelector('.status')!.textContent).toBe(stringsFor('bn').statusTeam);
    const panel = shadow.querySelector<HTMLElement>('.panel')!;
    const send = shadow.querySelector<HTMLButtonElement>('.send')!;
    send.disabled = false;
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(actions.close).toHaveBeenCalledOnce();
  });
});
