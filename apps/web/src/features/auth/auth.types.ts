import type { SignUpCodeChannel } from '@dakly/contracts/auth';

export type AuthConfig = {
  legal: { termsUrl: string; privacyUrl: string; termsVersion: string } | null;
  googleClientId: string | null;
  signupCodeChannel: SignUpCodeChannel;
};
