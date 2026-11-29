import { describe, expect, it, vi } from 'vitest';

import { WebPushDriver } from './web-push-driver';

const target = { endpoint: 'https://push.example/abc', p256dh: 'key', auth: 'secret' };
const message = { title: 'A chat needs a person', body: null, url: '/chats' };
const credentials = { publicKey: 'pub', privateKey: 'priv', subject: 'mailto:ops@dakly.test' };

describe('WebPushDriver', () => {
  it('sends the message as JSON with the VAPID details', async () => {
    const sender = vi.fn().mockResolvedValue({ statusCode: 201 });
    expect(await new WebPushDriver(sender).send(target, message, credentials)).toBe('sent');
    expect(sender.mock.calls[0]![0]).toEqual({
      endpoint: target.endpoint,
      keys: { p256dh: 'key', auth: 'secret' },
    });
    expect(JSON.parse(sender.mock.calls[0]![1])).toEqual(message);
    expect(sender.mock.calls[0]![2].vapidDetails).toEqual(credentials);
  });

  it.each([404, 410])('reports a device the browser dropped (%i) as gone', async (statusCode) => {
    const sender = vi.fn().mockRejectedValue({ statusCode });
    expect(await new WebPushDriver(sender).send(target, message, credentials)).toBe('gone');
  });

  it('fails without the endpoint or keys in the error when the push service is down', async () => {
    const sender = vi.fn().mockRejectedValue({ statusCode: 503, endpoint: target.endpoint });
    const failure = await new WebPushDriver(sender)
      .send(target, message, credentials)
      .catch((e) => e);
    expect(failure.code).toBe('PUSH_SEND_FAILED');
    expect(JSON.stringify(failure.message)).not.toContain('push.example');
  });
});
