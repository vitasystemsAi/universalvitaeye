import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  store: new Map<string, string>(),
  stay: vi.fn(),
  env: { NODE_ENV: 'production', EVIDENCE_URL_SECRET: 'x'.repeat(32) },
  warn: vi.fn(),
}));
vi.mock('../config/env', () => ({ env: h.env }));
vi.mock('../config/logger', () => ({ logger: { warn: h.warn, info: vi.fn(), error: vi.fn() } }));
vi.mock('../config/redis', () => ({
  redis: {
    incr: async (k: string) => { const n = Number(h.store.get(k) ?? 0) + 1; h.store.set(k, String(n)); return n; },
    expire: async () => 1,
    get: async (k: string) => h.store.get(k) ?? null,
    set: async (k: string, v: string) => { h.store.set(k, v); return 'OK'; },
    del: async (k: string) => (h.store.delete(k) ? 1 : 0),
  },
}));
vi.mock('./vitaStayLink', () => ({ sendStayEnrollOtp: h.stay }));

import { requestEnrollOtp, verifiedMobile, verifyEnrollOtp } from './enrollAccess.service';

const CODE = '123456789012';
const MOBILE = '9876543210';
const lastOtp = () => h.stay.mock.calls.at(-1)![2] as string;
const other = (otp: string) => (otp === '000000' ? '111111' : '000000');
const codeOf = (p: Promise<unknown>) => p.then(() => null, (e: { code: string }) => e.code);

beforeEach(() => {
  h.store.clear();
  vi.clearAllMocks();
  h.env.NODE_ENV = 'production';
  h.stay.mockResolvedValue({ registered: true, sent: true });
});

describe('enrollment code', () => {
  it('gives access to the verified mobile, for this hostel link only', async () => {
    await requestEnrollOtp(CODE, `+91 ${MOBILE}`);
    const { token, mobile } = await verifyEnrollOtp(CODE, MOBILE, lastOtp());
    expect(mobile).toBe(MOBILE);
    expect(await verifiedMobile(CODE, token)).toBe(MOBILE);
    expect(await codeOf(verifiedMobile('999999999999', token))).toBe('ENROLL_SESSION_EXPIRED');
    expect(await codeOf(verifiedMobile(CODE, 'made-up'))).toBe('ENROLL_SESSION_EXPIRED');
  });

  it('keeps neither the code nor the token readable in the store', async () => {
    await requestEnrollOtp(CODE, MOBILE);
    const otp = lastOtp();
    expect([...h.store.values()]).not.toContain(otp);
    const { token } = await verifyEnrollOtp(CODE, MOBILE, otp);
    expect([...h.store.keys()].join()).not.toContain(token);
  });

  it('answers the same for a mobile that is not registered', async () => {
    const known = await requestEnrollOtp(CODE, MOBILE);
    h.stay.mockResolvedValue({ registered: false, sent: false });
    expect(await requestEnrollOtp(CODE, '9000000000')).toEqual(known);
    expect(await codeOf(verifyEnrollOtp(CODE, '9000000000', lastOtp()))).toBe('OTP_INVALID');
  });

  it('works once', async () => {
    await requestEnrollOtp(CODE, MOBILE);
    await verifyEnrollOtp(CODE, MOBILE, lastOtp());
    expect(await codeOf(verifyEnrollOtp(CODE, MOBILE, lastOtp()))).toBe('OTP_INVALID');
  });

  it('refuses even the right code after five wrong ones', async () => {
    await requestEnrollOtp(CODE, MOBILE);
    for (let i = 0; i < 5; i += 1) expect(await codeOf(verifyEnrollOtp(CODE, MOBILE, other(lastOtp())))).toBe('OTP_INVALID');
    expect(await codeOf(verifyEnrollOtp(CODE, MOBILE, lastOtp()))).toBe('OTP_INVALID');
  });

  it('stops sending after three codes', async () => {
    for (let i = 0; i < 3; i += 1) await requestEnrollOtp(CODE, MOBILE);
    expect(await codeOf(requestEnrollOtp(CODE, MOBILE))).toBe('OTP_LIMIT');
    expect(h.stay).toHaveBeenCalledTimes(3);
  });

  it('says so when nothing could be sent, and logs the code only in development', async () => {
    h.stay.mockResolvedValue({ registered: true, sent: false });
    expect(await codeOf(requestEnrollOtp(CODE, MOBILE))).toBe('OTP_NOT_SENT');
    expect(h.warn).not.toHaveBeenCalled();
    h.env.NODE_ENV = 'development';
    expect(JSON.stringify(await requestEnrollOtp(CODE, MOBILE))).not.toContain(lastOtp());
    expect(h.warn.mock.calls[0][1]).toContain(lastOtp());
  });
});
