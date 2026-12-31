import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';
import type { Request } from 'express';
import { redis } from '../config/redis';
import { env } from '../config/env';

function store(prefix: string) {
  if (env.isTest) return undefined;
  return new RedisStore({
    prefix: `vita:rl:${prefix}:`,
    sendCommand: (command: string, ...args: string[]) => redis.call(command, ...args) as Promise<RedisReply>,
  });
}

const handler: Options['handler'] = (_req, res) => {
  res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' } });
};

export const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store('api'),
  handler,
});

/** Brute-force protection for credential endpoints (complements per-account lockout). */
export const authLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 20,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store('auth'),
  handler,
});

export const sensitiveLimiter = rateLimit({
  windowMs: 60_000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store('sensitive'),
  handler,
});

const enrollCodeOf = (req: Request) => {
  const fromParams = typeof req.params?.code === 'string' ? req.params.code : '';
  if (/^\d{12}$/.test(fromParams)) return fromParams;
  const match = String(req.path || '').match(/\/(\d{12})(?:\/|$)/);
  return match?.[1] || 'unknown';
};

const enrollSessionOf = (req: Request) => {
  const raw = String(req.get('x-enroll-session') || '').trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(raw) ? raw : 'nosession';
};

const enrollIp = (req: Request) => ipKeyGenerator(req.ip || 'unknown');

/** Lookup and five-face submit. Keyed by phone session so hostel Wi-Fi does not share one bucket. */
export const publicEnrollLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 40,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store('public-enroll'),
  keyGenerator: (req) => `${enrollIp(req)}:${enrollCodeOf(req)}:${enrollSessionOf(req)}`,
  handler,
});

/** Codes cost money and can be guessed, so these count by address alone: a session is free to invent. */
export const publicEnrollOtpLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 60,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store('public-enroll-otp'),
  keyGenerator: (req) => enrollIp(req),
  handler,
});

/** Pose-guide polls about every 750 ms. A five-angle capture needs hundreds of checks. */
export const publicEnrollPoseLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 1200,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store('public-enroll-pose'),
  keyGenerator: (req) => `${enrollIp(req)}:${enrollCodeOf(req)}:${enrollSessionOf(req)}`,
  handler,
});

/** Coarse cap so one public IP cannot mint unlimited enroll sessions. */
export const publicEnrollPoseIpLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 6000,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  store: store('public-enroll-pose-ip'),
  keyGenerator: (req) => enrollIp(req),
  handler,
});
