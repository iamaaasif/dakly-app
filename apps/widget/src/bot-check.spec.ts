import { describe, expect, it } from 'vitest';

import { readFrameMessage, solveBotCheck } from './bot-check';

describe('bot check frame messages', () => {
  it('reads only the messages the frame sends', () => {
    expect(readFrameMessage({ source: 'dakly-bot-check', type: 'token', token: 'abc' })).toEqual({
      type: 'token',
      token: 'abc',
    });
    expect(readFrameMessage({ source: 'dakly-bot-check', type: 'show' })).toEqual({ type: 'show' });
    expect(readFrameMessage({ source: 'other', type: 'token', token: 'abc' })).toBeUndefined();
    expect(readFrameMessage({ source: 'dakly-bot-check', type: 'token' })).toBeUndefined();
    expect(
      readFrameMessage({ source: 'dakly-bot-check', type: 'token', token: 5 }),
    ).toBeUndefined();
    expect(readFrameMessage({ source: 'dakly-bot-check', type: 'boom' })).toBeUndefined();
    expect(readFrameMessage('dakly-bot-check')).toBeUndefined();
    expect(readFrameMessage(null)).toBeUndefined();
  });
});

describe('solveBotCheck', () => {
  function message(
    frame: HTMLIFrameElement,
    origin: string,
    data: unknown,
    source?: Window | null,
  ) {
    window.dispatchEvent(
      new MessageEvent('message', { origin, data, source: source ?? frame.contentWindow }),
    );
  }

  it('frames the API page and resolves with the token from that frame only', async () => {
    const result = solveBotCheck('https://api.dakly.test');
    const frame = document.querySelector('iframe')!;
    expect(frame.src).toBe(
      `https://api.dakly.test/public/website-chat/bot-check?parent=${encodeURIComponent(location.origin)}`,
    );
    const token = { source: 'dakly-bot-check', type: 'token', token: 'good' };
    message(frame, 'https://evil.test', token);
    message(frame, 'https://api.dakly.test', token, window);
    message(frame, 'https://api.dakly.test', { source: 'dakly-bot-check', type: 'show' });
    expect(frame.style.width).toBe('300px');
    message(frame, 'https://api.dakly.test', token);
    expect(await result).toBe('good');
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('gives up when the frame reports an error', async () => {
    const result = solveBotCheck('https://api.dakly.test');
    const frame = document.querySelector('iframe')!;
    message(frame, 'https://api.dakly.test', { source: 'dakly-bot-check', type: 'error' });
    expect(await result).toBeUndefined();
  });
});
