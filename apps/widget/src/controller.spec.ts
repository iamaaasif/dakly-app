import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Api, ApiFailure, Result } from './api';
import { Controller } from './controller';
import { Storage } from './storage';
import type { ViewModel } from './view';

const widget = {
  color: '#1a7f5a',
  greeting: 'Hi',
  hoursMessage: '',
  pageGreetings: [],
  position: 'right',
} as const;
const session = (token = 't1') => ({
  visitorToken: token,
  expiresAt: '2026-12-29T00:00:00Z',
  botCheckSiteKey: null,
  isAiLive: true,
  widget,
});
const fail = (kind: ApiFailure['kind']): Result<never> => ({ ok: false, failure: { kind } });
const NOW = Date.parse('2026-11-29T06:00:00Z');

function memory() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const path = { current: '/' };

// A real jsdom socket closes after its test ends and the controller then falls back to polling, so
// every controller is closed after its test and the fake api can always answer a poll.
const built: Controller[] = [];
afterEach(() => {
  for (const controller of built.splice(0)) controller.close();
});

function build(api: Partial<Record<keyof Api, unknown>>, store = memory()) {
  const models: ViewModel[] = [];
  let id = 0;
  const controller = new Controller({
    api: { token: undefined, poll: () => new Promise(() => {}), ...api } as unknown as Api,
    siteKey: 'dk_site_x',
    storage: new Storage('dk_site_x', store),
    socketUrl: 'ws://api/realtime/visitor',
    now: () => NOW,
    newId: () => `client-${++id}`,
    previewUrl: () => 'blob:preview',
    language: 'en',
    pathname: () => path.current,
    solveBotCheck: async () => 'bot-token',
    onChange: (model) => models.push(model),
  });
  built.push(controller);
  return { controller, models, store };
}

describe('Controller', () => {
  it('says the closed note only when the AI is off', async () => {
    const note = { ...widget, hoursMessage: 'We reply from 10am' };
    const modelFor = async (isAiLive: boolean) => {
      const { controller, models } = build({
        startSession: async () => ({ ok: true, value: { ...session(), widget: note, isAiLive } }),
        history: async () => ({ ok: true, value: { messages: [] } }),
      });
      await controller.init();
      await controller.open();
      return models.at(-1)!;
    };
    expect((await modelFor(true)).hoursMessage).toBe('');
    expect((await modelFor(false)).hoursMessage).toBe('We reply from 10am');
  });

  it('greets by the page the visitor is on now', async () => {
    const withRules = {
      ...widget,
      pageGreetings: [{ path: '/shoes', greeting: 'Looking for shoes?' }],
    };
    const { controller, models } = build({
      startSession: async () => ({ ok: true, value: { ...session(), widget: withRules } }),
      history: async () => ({ ok: true, value: { messages: [] } }),
    });
    await controller.init();
    path.current = '/shoes';
    await controller.open();
    expect(models.at(-1)!.greeting).toBe('Looking for shoes?');
    path.current = '/bags';
    await controller.open();
    expect(models.at(-1)!.greeting).toBe('Hi');
    path.current = '/';
  });

  it('reuses a saved session without asking the server', async () => {
    const startSession = vi.fn(async () => ({ ok: true, value: session() }));
    const first = build({ startSession });
    await first.controller.init();
    const second = build({ startSession }, first.store);
    expect((await second.controller.init())?.token).toBe('t1');
    expect(startSession).toHaveBeenCalledOnce();
  });

  it('holds the shop page details until the chat has a message, sends them once, and not again on a later page', async () => {
    const identify = vi.fn(async () => ({ ok: true, value: { saved: true } }));
    const send = vi.fn(async () => ({ ok: true, value: { stored: true } }));
    const first = build({ identify, send });
    await first.controller.identify({ name: 'Rahim Uddin', email: 'rahim@example.com' });
    expect(identify).not.toHaveBeenCalled();
    await first.controller.send('hi');
    expect(identify).toHaveBeenCalledExactlyOnceWith({
      name: 'Rahim Uddin',
      email: 'rahim@example.com',
    });
    await first.controller.send('hello again');
    expect(identify).toHaveBeenCalledOnce();

    // The same details on the next page of the visit, and in a chat that already has messages.
    const next = build({ identify, send }, first.store);
    await next.controller.send('hi');
    await next.controller.identify({ name: 'Rahim Uddin', email: 'rahim@example.com' });
    expect(identify).toHaveBeenCalledOnce();
    await next.controller.identify({ name: 'Rahim Uddin', phone: '01712345678' });
    expect(identify).toHaveBeenCalledTimes(2);
  });

  it('keeps details that could not go through a dropped connection and drops refused ones', async () => {
    const identify = vi
      .fn()
      .mockResolvedValueOnce(fail('network'))
      .mockResolvedValueOnce(fail('invalid'))
      .mockResolvedValue({ ok: true, value: { saved: true } });
    const { controller } = build({
      identify,
      send: async () => ({ ok: true, value: { stored: true } }),
    });
    await controller.send('hi');
    await controller.identify({ name: 'Rahim Uddin' });
    await controller.send('again');
    expect(identify).toHaveBeenCalledTimes(2);
    await controller.send('and again');
    expect(identify).toHaveBeenCalledTimes(2);
  });

  it('keeps a message that could not be sent, and sends it again with the same id when back online', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(fail('network'))
      .mockResolvedValue({ ok: true, value: { stored: true } });
    const { controller, models } = build({ send });
    await controller.send('দাম কত?');
    expect(controller.chat.messages).toMatchObject([{ text: 'দাম কত?', status: 'failed' }]);
    controller.setOnline(false);
    controller.setOnline(true);
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[0]![0].clientMessageId).toBe(send.mock.calls[1]![0].clientMessageId);
    await vi.waitFor(() => expect(controller.chat.messages[0]!.status).toBe('sent'));
    expect(models.at(-1)!.banner).toBe('none');
  });

  it('starts a new session when the token was refused, then sends', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(fail('unauthorized'))
      .mockResolvedValue({ ok: true, value: { stored: true } });
    const startSession = vi.fn(async () => ({ ok: true, value: session('t2') }));
    const { controller } = build({ send, startSession });
    await controller.send('hi');
    expect(startSession).toHaveBeenCalledOnce();
    expect(controller.chat.messages[0]!.status).toBe('sent');
  });

  it('runs the bot check when the first message is refused, then sends once with the token', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(fail('bot_check'))
      .mockResolvedValue({ ok: true, value: { stored: true } });
    const startSession = vi.fn(async () => ({
      ok: true,
      value: { ...session(), botCheckSiteKey: '0x4AAA' },
    }));
    const { controller } = build({ send, startSession });
    await controller.init();
    await controller.send('hi');
    expect(send.mock.calls[1]![0].botCheckToken).toBe('bot-token');
    expect(controller.chat.messages[0]!.status).toBe('sent');
  });

  it('shows the chat as unavailable when the site is not allowed', async () => {
    const { controller, models } = build({
      startSession: async () => fail('forbidden'),
    });
    expect(await controller.init()).toBeUndefined();
    await controller.open();
    expect(models.at(-1)!.banner).toBe('ended');
  });

  it('uploads a photo first, then sends its upload id once', async () => {
    const uploadSlot = vi.fn(async () => ({
      ok: true,
      value: { uploadId: 'u1', uploadUrl: 'https://store/put', expiresInSeconds: 300 },
    }));
    const putPhoto = vi.fn(async () => true);
    const send = vi.fn(async () => ({ ok: true, value: { stored: true } }));
    const { controller, models } = build({
      startSession: async () => ({ ok: true, value: session() }),
      uploadSlot,
      putPhoto,
      send,
    });
    await controller.init();
    await controller.sendPhoto(new Blob(['x'], { type: 'image/png' }));
    expect(uploadSlot).toHaveBeenCalledWith({ contentType: 'image/png', sizeBytes: 1 });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ text: '', uploadIds: ['u1'] }));
    expect(models.at(-1)!.messages[0]).toMatchObject({ photoUrl: 'blob:preview', status: 'sent' });
  });

  it('runs the bot check and asks for the photo link again when the 4th photo is refused', async () => {
    const uploadSlot = vi
      .fn()
      .mockResolvedValueOnce(fail('bot_check'))
      .mockResolvedValueOnce({
        ok: true,
        value: { uploadId: 'u4', uploadUrl: 'https://store/put', expiresInSeconds: 300 },
      });
    const send = vi.fn(async () => ({ ok: true, value: { stored: true } }));
    const { controller } = build({
      startSession: async () => ({ ok: true, value: { ...session(), botCheckSiteKey: '0x4AAA' } }),
      uploadSlot,
      putPhoto: async () => true,
      send,
    });
    await controller.init();
    await controller.sendPhoto(new Blob(['x'], { type: 'image/png' }));
    expect(uploadSlot).toHaveBeenLastCalledWith({
      contentType: 'image/png',
      sizeBytes: 1,
      botCheckToken: 'bot-token',
    });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ uploadIds: ['u4'] }));
  });

  it('refuses a photo of the wrong type without a request, and keeps a failed upload for retry', async () => {
    const uploadSlot = vi.fn(async () => fail('server'));
    const { controller, models } = build({
      startSession: async () => ({ ok: true, value: session() }),
      uploadSlot,
    });
    await controller.init();
    await controller.sendPhoto(new Blob(['x'], { type: 'application/pdf' }));
    expect(models.at(-1)!.banner).toBe('photoRefused');
    expect(uploadSlot).not.toHaveBeenCalled();
    await controller.sendPhoto(new Blob(['x'], { type: 'image/png' }));
    expect(models.at(-1)!).toMatchObject({ banner: 'photoFailed' });
    expect(models.at(-1)!.messages[0]!.status).toBe('failed');
  });

  it('asks for a phone number only after the shop replies, saves it, and never asks again', async () => {
    const savePhone = vi.fn(async () => ({ ok: true, value: { saved: true } }));
    const history = vi.fn(async () => ({ ok: true, value: { messages: [] } }));
    const { controller, models, store } = build({
      startSession: async () => ({ ok: true, value: session() }),
      send: async () => ({ ok: true, value: { stored: true } }),
      history,
      savePhone,
    });
    await controller.init();
    await controller.send('price?');
    expect(models.at(-1)!.phone).toBe('none');
    controller.chat.receive({
      id: 'm2',
      from: 'shop',
      text: '500 taka',
      createdAt: '2026-11-29T06:00:01Z',
    });
    await controller.send('ok');
    expect(models.at(-1)!.phone).toBe('ask');
    await controller.savePhone('01712345678');
    expect(savePhone).toHaveBeenCalledWith('01712345678');
    expect(models.at(-1)!.phone).toBe('thanks');
    const next = build(
      {
        startSession: async () => ({ ok: true, value: session() }),
        send: async () => ({ ok: true, value: { stored: true } }),
      },
      store,
    );
    await next.controller.init();
    next.controller.chat.receive({
      id: 'm1',
      from: 'visitor',
      text: 'a',
      createdAt: '2026-11-29T06:00:00Z',
    });
    next.controller.chat.receive({
      id: 'm2',
      from: 'shop',
      text: 'b',
      createdAt: '2026-11-29T06:00:01Z',
    });
    await next.controller.send('c');
    expect(next.models.at(-1)!.phone).toBe('none');
  });

  it('sends a call-back request once, shows it in the chat and stops asking for a number', async () => {
    const requestCallback = vi
      .fn()
      .mockResolvedValueOnce(fail('network'))
      .mockResolvedValue({ ok: true, value: { stored: true } });
    const history = vi.fn(async () => ({ ok: true, value: { messages: [] } }));
    const { controller, models } = build({
      startSession: async () => ({ ok: true, value: session() }),
      requestCallback,
      history,
    });
    await controller.init();
    controller.openCallback();
    expect(models.at(-1)!.callback).toBe('form');
    await controller.requestCallback('01712345678', 'after 5');
    await controller.requestCallback('01712345678', 'after 5');
    const [first, second] = requestCallback.mock.calls.map(([body]) => body);
    expect(second.clientMessageId).toBe(first.clientMessageId);
    expect(second).toMatchObject({ phone: '01712345678', note: 'after 5', language: 'en' });
    expect(models.at(-1)!.callback).toBe('thanks');
    // A later request is a new request.
    await controller.requestCallback('01712345678', '');
    expect(requestCallback.mock.calls[2]![0].clientMessageId).not.toBe(first.clientMessageId);
  });

  it('keeps the call-back form open with a note when the number is refused', async () => {
    const { controller, models } = build({
      startSession: async () => ({ ok: true, value: session() }),
      requestCallback: async () => fail('invalid'),
    });
    await controller.init();
    await controller.requestCallback('123', '');
    expect(models.at(-1)!.callback).toBe('invalid');
  });

  it('asks again with a note when the number is refused', async () => {
    const { controller, models } = build({
      startSession: async () => ({ ok: true, value: session() }),
      savePhone: async () => fail('invalid'),
    });
    await controller.init();
    await controller.savePhone('123');
    expect(models.at(-1)!.phone).toBe('invalid');
  });

  it('does not call the number wrong when the save fails for another reason', async () => {
    const { controller, models } = build({
      startSession: async () => ({ ok: true, value: session() }),
      savePhone: async () => fail('rate_limited'),
    });
    await controller.init();
    await controller.savePhone('01712345678');
    expect(models.at(-1)!.phone).not.toBe('invalid');
    expect(models.at(-1)!.banner).toBe('rate_limited');
  });
});
