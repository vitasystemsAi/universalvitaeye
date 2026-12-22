import { z } from 'zod';
import { LINK_CODE } from '../services/vitaStayLinkCode';

export const enrollCodeParam = z.object({
  code: z.string().regex(LINK_CODE, 'Invalid hostel QR code'),
});

export const sessionTokenParam = z.object({
  token: z.string().regex(/^[a-f0-9]{32}$/, 'Invalid enrollment session'),
});

export const lookupMobileSchema = z.object({
  mobile: z
    .string()
    .trim()
    .min(10, 'Enter a 10-digit mobile number')
    .max(15, 'Enter a 10-digit mobile number'),
});

export const confirmIdentitySchema = z.object({
  confirmedName: z.union([z.literal(true), z.literal('true')]).transform(() => true as const),
});

export const selfConsentSchema = z.object({
  identityConfirmed: z.enum(['true']).transform(() => true as const),
  biometricConsent: z.enum(['true']).transform(() => true as const),
  purposeConsent: z.enum(['true']).transform(() => true as const),
  privacyAcknowledged: z.enum(['true']).transform(() => true as const),
});
