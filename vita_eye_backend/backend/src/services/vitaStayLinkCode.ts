/** 12 digits, including codes that start with zero. */
export const LINK_CODE = /^\d{12}$/;

/** Last 10 digits of a phone, which is the hostel person's reference id. */
export function mobileDigits(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : '';
  return /^\d{10}$/.test(ten) ? ten : null;
}

const nameKey = (name: string | null | undefined) => (name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Ignores case, spacing and punctuation, so "Sky In Coliving PG - KBHP" equals "SKY IN COLIVING PG KBHP". */
export function sameHostelName(a: string | null | undefined, b: string | null | undefined): boolean {
  const key = nameKey(a);
  return key.length > 0 && key === nameKey(b);
}

export function stayTenantReady(mobile: string | null | undefined, roomNumber: string | null | undefined) {
  const reasons: string[] = [];
  if (!mobileDigits(mobile)) reasons.push('no 10-digit mobile in Vita Stay');
  if (!roomNumber?.trim()) reasons.push('no room number in Vita Stay');
  if (!reasons.length) return { ready: true as const, blockedReason: null };
  return { ready: false as const, blockedReason: `This tenant has ${reasons.join(' and ')}` };
}
