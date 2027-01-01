import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  store: new Map<string, string>(),
  env: { VITA_LINK_SECRET: 'link-secret' },
}));
vi.mock('../config/env', () => ({ env: h.env }));
vi.mock('../config/redis', () => ({
  redis: {
    get: async (k: string) => h.store.get(k) ?? null,
    set: async (k: string, v: string) => { h.store.set(k, v); return 'OK'; },
  },
}));

import { acceptEnrollInvite, verifiedMobile } from './enrollAccess.service';

const CODE = '123456789012';
const MOBILE = '9876543210';
const codeOf = (p: Promise<unknown>) => p.then(() => null, (e: { code: string }) => e.code);

beforeEach(() => h.store.clear());

describe('personal enrollment link', () => {
  const inSeconds = (s: number) => Math.floor(Date.now() / 1000) + s;
  const sign = (code: string, mobile: string, expires: number, secret = 'link-secret') =>
    `${mobile}.${expires}.${crypto.createHmac('sha256', secret).update(`enroll-invite:${code}:${mobile}:${expires}`).digest('base64url')}`;

  it('opens for that mobile, at this hostel only', async () => {
    const { token } = await acceptEnrollInvite(CODE, sign(CODE, MOBILE, inSeconds(60)));
    expect(await verifiedMobile(CODE, token)).toBe(MOBILE);
    expect([...h.store.keys()].join()).not.toContain(token);
    expect(await codeOf(verifiedMobile('999999999999', token))).toBe('ENROLL_SESSION_EXPIRED');
  });

  it('refuses an expired, altered or forged invite', async () => {
    const good = sign(CODE, MOBILE, inSeconds(60));
    for (const bad of [
      sign(CODE, MOBILE, inSeconds(-1)),
      good.replace(MOBILE, '9000000000'),
      sign('999999999999', MOBILE, inSeconds(60)),
      sign(CODE, MOBILE, inSeconds(60), 'other'),
      'junk',
    ]) expect(await codeOf(acceptEnrollInvite(CODE, bad))).toBe('ENROLL_INVITE_EXPIRED');
  });

  it('refuses everything when the link secret is not set', async () => {
    h.env.VITA_LINK_SECRET = '';
    try {
      expect(await codeOf(acceptEnrollInvite(CODE, `${MOBILE}.${inSeconds(60)}.x`))).toBe('ENROLL_INVITE_EXPIRED');
    } finally {
      h.env.VITA_LINK_SECRET = 'link-secret';
    }
  });
});
