import { z } from 'zod';

import { bdMobileSchema } from './phone';

export const passwordSchema = z.string().min(8).max(128).regex(/[0-9]/);
export const signUpCodeChannelSchema = z.enum(['email', 'sms']).default('email');
export type SignUpCodeChannel = z.infer<typeof signUpCodeChannelSchema>;
export const emailSchema = z
  .email()
  .max(254)
  .transform((value) => value.toLowerCase());

export const signUpSources = [
  'facebook',
  'facebook_group',
  'youtube',
  'chatgpt',
  'google_search',
  'phone_call',
  'other',
] as const;
export const signUpSchema = z.strictObject({
  purpose: z.literal('sign_up'),
  name: z.string().trim().min(1).max(120),
  phone: bdMobileSchema.optional(),
  email: emailSchema.optional(),
  termsVersion: z.string().trim().min(1).max(100),
  // How the owner heard about Dakly. The free text is kept only when the source is "other".
  source: z.enum(signUpSources).optional(),
  sourceOther: z.string().trim().min(1).max(200).optional(),
});
export const requestCodeSchema = z.discriminatedUnion('purpose', [
  signUpSchema.extend({ channel: signUpCodeChannelSchema.removeDefault().optional() }),
  z.strictObject({
    purpose: z.literal('sign_in'),
    phone: bdMobileSchema,
    channel: signUpCodeChannelSchema.removeDefault().optional(),
  }),
]);
const verificationFields = {
  code: z.string().regex(/^\d{6}$/),
  isRemembered: z.boolean().default(false),
};
export const verifyCodeSchema = z.discriminatedUnion('purpose', [
  z.strictObject({
    ...verificationFields,
    purpose: z.literal('sign_up'),
    password: passwordSchema.optional(),
    phone: bdMobileSchema.optional(),
    email: emailSchema.optional(),
  }),
  z.strictObject({ ...verificationFields, purpose: z.literal('sign_in'), phone: bdMobileSchema }),
]);
export type SignUpSource = (typeof signUpSources)[number];
export type SignUpInput = z.infer<typeof signUpSchema>;
export type RequestCodeInput = z.infer<typeof requestCodeSchema>;
export type VerifyCodeInput = z.infer<typeof verifyCodeSchema>;
export type CodePurpose =
  | 'totp_setup'
  | 'totp_recovery_phone'
  | 'totp_recovery_email'
  | 'google_email'
  | 'sign_up'
  | 'sign_in'
  | 'reset_password'
  | 'add_email'
  | 'email_change_proof'
  | 'password_change_proof'
  | 'ownership_transfer'
  | 'support_approval'
  | 'staff_recovery_phone'
  | 'staff_recovery_email';

export const requestEmailCodeSchema = z.strictObject({ email: emailSchema });
export const verifyEmailCodeSchema = requestEmailCodeSchema.extend({
  code: z.string().regex(/^\d{6}$/),
  isRemembered: z.boolean().default(false),
});
export const changeEmailSchema = z.union([
  requestEmailCodeSchema.extend({ proofCode: z.string().regex(/^\d{6}$/) }),
  requestEmailCodeSchema.extend({ currentPassword: z.string().min(1).max(128) }),
]);
export const verifyNewEmailSchema = requestEmailCodeSchema.extend({
  code: z.string().regex(/^\d{6}$/),
});
export type RequestEmailCodeInput = z.infer<typeof requestEmailCodeSchema>;
export type VerifyEmailCodeInput = z.infer<typeof verifyEmailCodeSchema>;
export type ChangeEmailInput = z.infer<typeof changeEmailSchema>;
export type VerifyNewEmailInput = z.infer<typeof verifyNewEmailSchema>;

const currentPasswordSchema = z.string().min(1).max(128);
export const passwordIdentifierSchema = z.strictObject({
  identifier: z.union([bdMobileSchema, emailSchema]),
});
export const passwordSignInSchema = passwordIdentifierSchema.extend({
  password: currentPasswordSchema,
  isRemembered: z.boolean().default(false),
});
export const confirmPasswordResetSchema = passwordIdentifierSchema.extend({
  code: z.string().regex(/^\d{6}$/),
  password: passwordSchema,
  isRemembered: z.boolean().default(false),
});
export const changePasswordSchema = z.union([
  z.strictObject({ password: passwordSchema, currentPassword: currentPasswordSchema }),
  z.strictObject({ password: passwordSchema, proofCode: z.string().regex(/^\d{6}$/) }),
]);
export const requestPasswordProofSchema = z.strictObject({});
export type PasswordIdentifierInput = z.infer<typeof passwordIdentifierSchema>;
export type PasswordSignInInput = z.infer<typeof passwordSignInSchema>;
export type ConfirmPasswordResetInput = z.infer<typeof confirmPasswordResetSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const googleSignInSchema = z.strictObject({
  idToken: z.string().min(1).max(16384),
  // Needed only when this Google account has no Dakly account yet.
  termsVersion: z.string().trim().min(1).max(100).optional(),
  isRemembered: z.boolean().default(false),
});
export const verifyGoogleEmailSchema = z.strictObject({
  verificationTicket: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  code: z.string().regex(/^\d{6}$/),
  isRemembered: z.boolean().default(false),
});
export type GoogleSignInInput = z.infer<typeof googleSignInSchema>;
export type VerifyGoogleEmailInput = z.infer<typeof verifyGoogleEmailSchema>;
export type GoogleSignInPending = {
  status: 'email_verification_required';
  verificationTicket: string;
};

// Continue with Facebook starts as a browser navigation, so its input is a query string.
export const facebookStartSchema = z.strictObject({
  // Needed only when this Facebook account has no Dakly account yet.
  termsVersion: z.string().trim().min(1).max(100).optional(),
  remember: z.literal('1').optional(),
});
export type FacebookStartInput = z.infer<typeof facebookStartSchema>;

// Facebook adds fields such as error_reason and error_description, so unknown keys are dropped
// rather than rejected.
export const facebookCallbackSchema = z.object({
  code: z.string().min(1).max(2000).optional(),
  state: z.string().min(1).max(200).optional(),
  error: z.string().max(200).optional(),
});
export type FacebookCallbackInput = z.infer<typeof facebookCallbackSchema>;

export type SignInResponse = void | { status: 'totp_required'; challengeId: string };
export type GoogleSignInResponse = SignInResponse | GoogleSignInPending;
