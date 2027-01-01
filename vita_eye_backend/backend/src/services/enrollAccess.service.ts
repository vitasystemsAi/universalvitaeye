import crypto from 'node:crypto';
import { env } from '../config/env';
import { redis } from '../config/redis';
import { AppError } from '../utils/errors';

/**
 * The public enrollment page opens only from a person's own link, which the hostel owner shows from
 * Vita Stay. Nothing about a person is shown, stored or deleted from that page without it.
 */
const GRANT_TTL_SEC = 30 * 60;

const grantKey = (token: string) => `vita:enroll:grant:${crypto.createHash('sha256').update(token).digest('hex')}`;

/** Checks the signature made with the link secret for one hostel and one mobile. Vita Stay builds it in eyeEnrollInvite.js. */
export async function acceptEnrollInvite(code: string, invite: string) {
  const [mobile = '', expires = '', signature = ''] = invite.split('.');
  const expected = crypto.createHmac('sha256', env.VITA_LINK_SECRET).update(`enroll-invite:${code}:${mobile}:${expires}`).digest();
  const given = Buffer.from(signature, 'base64url');
  const genuine = Boolean(env.VITA_LINK_SECRET) && given.length === expected.length && crypto.timingSafeEqual(given, expected);
  if (!genuine || Number(expires) * 1000 <= Date.now()) {
    throw new AppError(410, 'ENROLL_INVITE_EXPIRED', 'This link has expired. Ask the hostel office for a new QR.');
  }
  const token = crypto.randomBytes(32).toString('base64url');
  await redis.set(grantKey(token), JSON.stringify({ code, mobile }), 'EX', GRANT_TTL_SEC);
  return { mobile, token };
}

/** The mobile behind a token from this same hostel link. */
export async function verifiedMobile(code: string, token: string): Promise<string> {
  const raw = await redis.get(grantKey(token));
  const grant = raw ? (JSON.parse(raw) as { code: string; mobile: string }) : null;
  if (grant?.code !== code) throw new AppError(410, 'ENROLL_SESSION_EXPIRED', 'This page was open too long. Scan your QR again.');
  return grant.mobile;
}
