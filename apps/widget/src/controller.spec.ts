import { describe, expect, it, vi } from 'vitest';

import type { Api, ApiFailure, Result } from './api';
import { Controller } from './controller';
import { Storage } from './storage';
import type { ViewModel } from './view';

const widget = { color: '#1a7f5a', greeting: 'Hi', hoursMessage: '', position: 'right' } as const;
const session = (token = 't1') => ({
  visitorToken: token,
  expiresAt: '2026-12-29T00:00:00Z',
  botCheckSiteKey: null,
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

function build(api: Partial<Record<keyof Api, unknown>>, store = memory()) {
  const models: ViewModel[] = [];
  let id = 0;
  const controller = new Controller({
    api: { token: undefined, ...api } as unknown as Api,
    siteKey: 'dk_site_x',
    storage: new Storage('dk_site_x', store),
    socketUrl: 'ws://api/realtime/visitor',
    now: () => NOW,
    newId: () => `client-${++id}`,
    solveBotCheck: async () => 'bot-token',
    onChange: (model) => models.push(model),
  });
  return { controller, models, store };
}

describe('Controller', () => {
  it('reuses a saved session without asking the server', async () => {
    const startSession = vi.fn(async () => ({ ok: true, value: session() }));
    const first = build({ startSession });
    await first.controller.init();
    const second = build({ startSession }, first.store);
    expect((await second.controller.init())?.token).toBe('t1');
    expect(startSession).toHaveBeenCalledOnce();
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
});
