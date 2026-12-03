import { afterEach, describe, expect, it, vi } from 'vitest';

import { webAllowedDevOrigins, webAuthConfig, webSupportWhatsapp } from './env';

afterEach(() => vi.unstubAllEnvs());
describe('Registration configuration', () => {
  it('leaves legal documents unset and keeps sign-up on email with legacy SMS config', () => {
    for (const key of [
      'WEB_TERMS_URL',
      'WEB_PRIVACY_URL',
      'WEB_TERMS_VERSION',
      'WEB_GOOGLE_CLIENT_ID',
    ])
      vi.stubEnv(key, '');
    vi.stubEnv('SIGNUP_CODE_CHANNEL', undefined);
    expect(webAuthConfig()).toEqual({
      legal: null,
      googleClientId: null,
      signupCodeChannel: 'email',
    });
    vi.stubEnv('SIGNUP_CODE_CHANNEL', 'sms');
    expect(webAuthConfig().signupCodeChannel).toBe('email');
  });
  it('rejects unsafe document schemes and invalid Google client identifiers', () => {
    vi.stubEnv('WEB_TERMS_URL', 'javascript:alert(1)');
    vi.stubEnv('WEB_PRIVACY_URL', 'https://example.test/privacy');
    vi.stubEnv('WEB_TERMS_VERSION', 'v1');
    expect(() => webAuthConfig()).toThrow();
    vi.stubEnv('WEB_TERMS_URL', 'https://example.test/terms');
    vi.stubEnv('WEB_GOOGLE_CLIENT_ID', 'invalid-client');
    expect(() => webAuthConfig()).toThrow();
  });
});
describe('Development origins', () => {
  it('reads comma-separated tunnel hosts and allows none by default', () => {
    vi.stubEnv('WEB_ALLOWED_DEV_ORIGINS', '');
    expect(webAllowedDevOrigins()).toEqual([]);
    vi.stubEnv('WEB_ALLOWED_DEV_ORIGINS', '*.ngrok-free.app, shop.example.test');
    expect(webAllowedDevOrigins()).toEqual(['*.ngrok-free.app', 'shop.example.test']);
  });
  it('rejects full URLs, which Next does not match', () => {
    vi.stubEnv('WEB_ALLOWED_DEV_ORIGINS', 'https://shop.ngrok-free.app');
    expect(() => webAllowedDevOrigins()).toThrow();
  });
});
describe('Support line', () => {
  it('shows the live support number unless another one is configured', () => {
    vi.stubEnv('WEB_SUPPORT_WHATSAPP', '');
    expect(webSupportWhatsapp()).toEqual({
      phone: '+880 19 1635 3441',
      url: 'https://wa.me/8801916353441',
    });
    vi.stubEnv('WEB_SUPPORT_WHATSAPP', '8801712345678');
    expect(webSupportWhatsapp().phone).toBe('+880 17 1234 5678');
    vi.stubEnv('WEB_SUPPORT_WHATSAPP', '+8801712345678');
    expect(() => webSupportWhatsapp()).toThrow();
  });
});
