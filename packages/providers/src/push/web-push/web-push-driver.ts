import webpush from 'web-push';

import type {
  PushCredentials,
  PushDriver,
  PushMessage,
  PushResult,
  PushTarget,
} from '../push-driver';

type Sender = (
  subscription: { endpoint: string; keys: { p256dh: string; auth: string } },
  payload: string,
  options: {
    vapidDetails: { subject: string; publicKey: string; privateKey: string };
    TTL: number;
    timeout: number;
  },
) => Promise<unknown>;

// A push that the browser cannot show for a day is no longer news.
const TTL_SECONDS = 24 * 60 * 60;

export class WebPushDriver implements PushDriver {
  constructor(private readonly sender: Sender = webpush.sendNotification) {}

  async send(
    target: PushTarget,
    message: PushMessage,
    credentials: PushCredentials,
  ): Promise<PushResult> {
    try {
      await this.sender(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify(message),
        { vapidDetails: credentials, TTL: TTL_SECONDS, timeout: 5000 },
      );
      return 'sent';
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) return 'gone';
      // The vendor error carries the endpoint and headers; none of it is kept.
      throw Object.assign(new Error('Push delivery failed'), { code: 'PUSH_SEND_FAILED' });
    }
  }
}
