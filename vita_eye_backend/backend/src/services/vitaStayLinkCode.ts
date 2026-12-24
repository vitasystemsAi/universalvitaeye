/** 12 digits, including codes that start with zero. */
export const LINK_CODE = /^\d{12}$/;

/** Last 10 digits of a phone, which is the hostel person's reference id. */
export function mobileDigits(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : '';
  return /^\d{10}$/.test(ten) ? ten : null;
}

export function stayTenantReady(mobile: string | null | undefined, roomNumber: string | null | undefined) {
  const reasons: string[] = [];
  if (!mobileDigits(mobile)) reasons.push('no 10-digit mobile in Vita Stay');
  if (!roomNumber?.trim()) reasons.push('no room number in Vita Stay');
  if (!reasons.length) return { ready: true as const, blockedReason: null };
  return { ready: false as const, blockedReason: `This tenant has ${reasons.join(' and ')}` };
}
