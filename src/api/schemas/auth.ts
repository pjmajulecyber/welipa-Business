import { z } from 'zod';

import { IdSchema, IsoDateSchema } from './common';

export const PhoneE164Schema = z.string().regex(/^\+\d{10,15}$/);

export const RegisterRequestSchema = z.object({ phone: PhoneE164Schema, language: z.enum(['en', 'sw']) });
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const OtpChallengeSchema = z.object({
  challengeId: IdSchema,
  resendAfterSeconds: z.number().int().nonnegative(),
  expiresAt: IsoDateSchema,
  codeLength: z.number().int().min(4).max(8),
});
export type OtpChallenge = z.infer<typeof OtpChallengeSchema>;

export const VerifyPhoneRequestSchema = z.object({ challengeId: IdSchema, code: z.string().regex(/^\d{4,8}$/) });
export type VerifyPhoneRequest = z.infer<typeof VerifyPhoneRequestSchema>;

export const TokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  accessTokenExpiresAt: IsoDateSchema,
});
export type Tokens = z.infer<typeof TokensSchema>;

export const AuthResultSchema = z.object({ tokens: TokensSchema, isNewUser: z.boolean() });
export type AuthResult = z.infer<typeof AuthResultSchema>;

/** Login is phone + OTP (device-bound). The app passcode is checked on the device and never sent. */
export const LoginRequestSchema = z.object({ phone: PhoneE164Schema, deviceId: IdSchema });
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RecoveryRequestSchema = z.object({ phone: PhoneE164Schema });
export type RecoveryRequest = z.infer<typeof RecoveryRequestSchema>;
