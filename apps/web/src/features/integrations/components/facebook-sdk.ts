import { z } from 'zod';

// Meta's Embedded Signup runs in a pop-up the Facebook JavaScript SDK opens; there is no redirect.
type SdkLoginResponse = { authResponse?: { code?: string } | null };
type FacebookSdk = {
  init(options: { appId: string; version: string }): void;
  login(callback: (response: SdkLoginResponse) => void, options: object): void;
};

const sdkAddress = 'https://connect.facebook.net/en_US/sdk.js';
const sdkVersion = 'v27.0';

let loading: Promise<FacebookSdk> | undefined;

export function loadFacebookSdk(appId: string): Promise<FacebookSdk> {
  loading ??= new Promise<FacebookSdk>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = sdkAddress;
    script.async = true;
    script.onload = () => {
      const sdk = (window as Window & { FB?: FacebookSdk }).FB;
      if (!sdk) return reject(new Error('Facebook did not load'));
      sdk.init({ appId, version: sdkVersion });
      resolve(sdk);
    };
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(new Error('Facebook did not load'));
    };
    document.head.append(script);
  });
  return loading;
}

const signupMessageSchema = z.object({
  type: z.literal('WA_EMBEDDED_SIGNUP'),
  event: z.string(),
  data: z.object({ phone_number_id: z.string(), waba_id: z.string() }).partial(),
});

export type SignupOutcome =
  | { kind: 'finished'; wabaId: string; phoneNumberId: string; coexistence: boolean }
  | { kind: 'cancelled' };

// The pop-up reports the new account in a message from facebook.com; the code arrives separately.
export function readSignupMessage(event: MessageEvent): SignupOutcome | undefined {
  if (!/^https:\/\/(www\.)?facebook\.com$/.test(event.origin) || typeof event.data !== 'string')
    return undefined;
  let value: unknown;
  try {
    value = JSON.parse(event.data);
  } catch {
    return undefined;
  }
  const message = signupMessageSchema.safeParse(value).data;
  if (!message) return undefined;
  const { phone_number_id: phoneNumberId, waba_id: wabaId } = message.data;
  if (message.event.startsWith('FINISH') && phoneNumberId && wabaId)
    return {
      kind: 'finished',
      wabaId,
      phoneNumberId,
      coexistence: message.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARD',
    };
  if (message.event === 'CANCEL' || message.event === 'ERROR') return { kind: 'cancelled' };
  return undefined;
}

// Meta runs its coexistence flow (scan a QR code in the WhatsApp Business app) only when asked by name.
export function openSignup(
  sdk: FacebookSdk,
  { configId, keepBusinessApp }: { configId: string; keepBusinessApp: boolean },
  onCode: (code: string | undefined) => void,
) {
  sdk.login((response) => onCode(response.authResponse?.code), {
    config_id: configId,
    response_type: 'code',
    override_default_response_type: true,
    extras: {
      setup: {},
      featureType: keepBusinessApp ? 'whatsapp_business_app_onboarding' : '',
      sessionInfoVersion: '3',
    },
  });
}
