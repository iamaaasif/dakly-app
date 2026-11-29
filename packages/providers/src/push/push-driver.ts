export type PushTarget = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string | null; url: string | null };
export type PushCredentials = { publicKey: string; privateKey: string; subject: string };
// 'gone' means the browser says the device no longer exists, so the caller removes it.
export type PushResult = 'sent' | 'gone';
export type PushDriver = {
  send(target: PushTarget, message: PushMessage, credentials: PushCredentials): Promise<PushResult>;
};
