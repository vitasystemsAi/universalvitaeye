import crypto from 'node:crypto';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { redis } from '../config/redis';
import { AppError } from '../utils/errors';
import { sendStayEnrollOtp } from './vitaStayLink';
import { mobileDigits } from './vitaStayLinkCode';

/**
 * Proof that the person on the public enrollment page holds the mobile on file. Nothing about a
 * tenant is shown, stored or deleted from that page without it.
 */
const OTP_TTL_SEC = 10 * 60;
const GRANT_TTL_SEC = 30 * 60;
const MAX_ATTEMPTS = 5;
const MAX_SENDS = 3;
const SEND_WINDOW_SEC = 15 * 60;

const otpKey = (code: string, mobile: string) => `vita:enroll:otp:${code}:${mobile}`;
const triesKey = (code: string, mobile: string) => `vita:enroll:tries:${code}:${mobile}`;
const sendsKey = (code: string, mobile: string) => `vita:enroll:sends:${code}:${mobile}`;
const grantKey = (token: string) => `vita:enroll:grant:${crypto.createHash('sha256').update(token).digest('hex')}`;
const digest = (code: string, mobile: string, otp: string) =>
  crypto.createHmac('sha256', env.EVIDENCE_URL_SECRET).update(`enroll-otp:${code}:${mobile}:${otp}`).digest('hex');

async function countWithin(key: string, seconds: number): Promise<number> {
  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, seconds);
  return count;
}

function requireMobile(raw: string): string {
  const mobile = mobileDigits(raw);
  if (!mobile) throw AppError.validation([{ path: 'mobile', message: 'Enter the 10-digit mobile registered at the hostel' }]);
  return mobile;
}

/** Answers the same way for an unknown mobile, so the page cannot be used to find out who lives here. */
export async function requestEnrollOtp(code: string, mobileRaw: string) {
  const mobile = requireMobile(mobileRaw);
  if ((await countWithin(sendsKey(code, mobile), SEND_WINDOW_SEC)) > MAX_SENDS) {
    throw new AppError(429, 'OTP_LIMIT', 'Too many codes were requested for this mobile. Try again in 15 minutes.');
  }
  const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
  const { registered, sent } = await sendStayEnrollOtp(code, mobile, otp);
  if (registered) {
    await redis.del(triesKey(code, mobile));
    await redis.set(otpKey(code, mobile), digest(code, mobile, otp), 'EX', OTP_TTL_SEC);
    if (!sent) {
      // A developer computer usually has no SMS account. The code goes to its log, never to the page.
      if (env.NODE_ENV !== 'development') {
        throw new AppError(503, 'OTP_NOT_SENT', 'The code could not be sent. Ask the hostel office to register your face instead.');
      }
      logger.warn({ mobileEnding: mobile.slice(-4) }, `Enrollment code (development only, not sent): ${otp}`);
    }
  }
  return { expiresInMinutes: OTP_TTL_SEC / 60 };
}

export async function verifyEnrollOtp(code: string, mobileRaw: string, otp: string) {
  const mobile = requireMobile(mobileRaw);
  const wrong = () => new AppError(400, 'OTP_INVALID', 'That code is wrong or has expired. Check it, or ask for a new one.');
  if ((await countWithin(triesKey(code, mobile), OTP_TTL_SEC)) > MAX_ATTEMPTS) {
    await redis.del(otpKey(code, mobile));
    throw wrong();
  }
  const expected = await redis.get(otpKey(code, mobile));
  const given = digest(code, mobile, otp);
  if (!expected || !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(given))) throw wrong();
  // Only the request that removes the code gets in, so a code works once.
  if ((await redis.del(otpKey(code, mobile))) !== 1) throw wrong();
  await redis.del(triesKey(code, mobile));
  const token = crypto.randomBytes(32).toString('base64url');
  await redis.set(grantKey(token), JSON.stringify({ code, mobile }), 'EX', GRANT_TTL_SEC);
  return { mobile, token };
}

/** The verified mobile behind a token from this same hostel link. */
export async function verifiedMobile(code: string, token: string): Promise<string> {
  const raw = await redis.get(grantKey(token));
  const grant = raw ? (JSON.parse(raw) as { code: string; mobile: string }) : null;
  if (grant?.code !== code) throw new AppError(410, 'ENROLL_SESSION_EXPIRED', 'Your verification has expired. Enter your mobile again.');
  return grant.mobile;
}
