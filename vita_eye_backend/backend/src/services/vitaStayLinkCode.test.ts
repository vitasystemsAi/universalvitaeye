import { describe, expect, it } from 'vitest';
import { LINK_CODE, mobileDigits, sameHostelName, stayTenantReady } from './vitaStayLinkCode';

describe('vita stay link helpers', () => {
  it('accepts a 12-digit code and keeps a leading zero', () => {
    expect(LINK_CODE.test('012345678901')).toBe(true);
    expect(LINK_CODE.test('12345678901')).toBe(false);
    expect(LINK_CODE.test('1234567890123')).toBe(false);
  });

  it('uses the last 10 digits of a phone', () => {
    expect(mobileDigits('+91 98765 43210')).toBe('9876543210');
    expect(mobileDigits('98765')).toBeNull();
    expect(mobileDigits(null)).toBeNull();
  });

  it('blocks face registration until name search has a mobile and a room', () => {
    expect(stayTenantReady('9876543210', '12').ready).toBe(true);
    expect(stayTenantReady('', '12').blockedReason).toMatch(/mobile/);
    expect(stayTenantReady('9876543210', '  ').blockedReason).toMatch(/room/);
  });

  it('treats hostel names as equal across case, spacing and punctuation only', () => {
    expect(sameHostelName('SKY IN COLIVING PG - KBHP', 'Sky In Coliving PG KBHP')).toBe(true);
    expect(sameHostelName('Sky In Coliving PG - KBHP', 'Sky In Coliving PG - HSR')).toBe(false);
    expect(sameHostelName('', '')).toBe(false);
    expect(sameHostelName(null, 'Sky')).toBe(false);
  });
});
