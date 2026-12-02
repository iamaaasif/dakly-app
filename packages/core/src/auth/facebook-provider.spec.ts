import { describe, expect, it } from 'vitest';

import { loadEnv } from '../platform/config/env';
import { createFacebookIdentityDriver } from './facebook-provider';

const base = {
  DATABASE_URL: 'postgres://localhost/dakly',
  REDIS_URL: 'redis://localhost',
  META_LOGIN_REDIRECT_URI: 'https://shop.example.test/api/auth/facebook/callback',
};

function clientId(url: string): string | null {
  return new URL(url).searchParams.get('client_id');
}

describe('createFacebookIdentityDriver', () => {
  it('signs in with the login app when one is set', () => {
    const env = loadEnv({
      ...base,
      META_APP_ID: 'channels-app',
      META_APP_SECRET: 'channels-secret',
      META_LOGIN_APP_ID: 'login-app',
      META_LOGIN_APP_SECRET: 'login-secret',
    });
    expect(clientId(createFacebookIdentityDriver(env)!.authorizeUrl('state'))).toBe('login-app');
  });

  it('refuses a login app id without its secret', () => {
    expect(() =>
      loadEnv({
        ...base,
        META_APP_ID: 'channels-app',
        META_APP_SECRET: 'channels-secret',
        META_LOGIN_APP_ID: 'login-app',
      }),
    ).toThrow('Set META_LOGIN_APP_ID and META_LOGIN_APP_SECRET together');
  });

  it('falls back to the channels app when no login app is set', () => {
    const env = loadEnv({
      ...base,
      META_APP_ID: 'channels-app',
      META_APP_SECRET: 'channels-secret',
    });
    expect(clientId(createFacebookIdentityDriver(env)!.authorizeUrl('state'))).toBe('channels-app');
  });
});
