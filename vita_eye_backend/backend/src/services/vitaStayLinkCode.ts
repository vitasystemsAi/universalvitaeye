/** 12 digits, including codes that start with zero. */
export const LINK_CODE = /^\d{12}$/;

/** Last 10 digits of a phone, which is the hostel person's reference id. */
export function mobileDigits(phone: string | null | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : '';
  return /^\d{10}$/.test(ten) ? ten : null;
}

const STAFF_PREFIX = 'Staff · ';

export interface StayPlace {
  personType?: 'resident' | 'staff';
  roomNumber?: string | null;
  role?: string | null;
}

/** What a person's room field holds: a tenant's room, or "Staff · Cook" for someone who works at the hostel. */
export function stayPlace(row: StayPlace): string {
  if (row.personType === 'staff') return `${STAFF_PREFIX}${row.role?.trim() || 'Team'}`.slice(0, 120);
  return String(row.roomNumber || '').trim().slice(0, 120);
}

export function isStaffPlace(place: string | null | undefined): boolean {
  return Boolean(place?.startsWith(STAFF_PREFIX));
}

/** Staff need only a mobile. Tenants need a room as well. */
export function stayPersonReady(row: StayPlace & { mobile?: string | null }) {
  if (row.personType !== 'staff') return stayTenantReady(row.mobile, row.roomNumber);
  if (mobileDigits(row.mobile)) return { ready: true as const, blockedReason: null };
  return { ready: false as const, blockedReason: 'This staff member has no 10-digit mobile in Vita Stay' };
}

export function stayTenantReady(mobile: string | null | undefined, roomNumber: string | null | undefined) {
  const reasons: string[] = [];
  if (!mobileDigits(mobile)) reasons.push('no 10-digit mobile in Vita Stay');
  if (!roomNumber?.trim()) reasons.push('no room number in Vita Stay');
  if (!reasons.length) return { ready: true as const, blockedReason: null };
  return { ready: false as const, blockedReason: `This tenant has ${reasons.join(' and ')}` };
}
