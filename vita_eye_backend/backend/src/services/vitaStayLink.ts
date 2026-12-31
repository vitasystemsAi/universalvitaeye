import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { LINK_CODE, stayPersonReady } from './vitaStayLinkCode';

export interface StayHostel {
  hostelId: number;
  name: string;
  city: string | null;
  address: string | null;
  capacity: number | null;
  contactPhone: string | null;
  contactEmail: string | null;
  status: string;
}

/** A tenant, or a staff member when personType is 'staff'. An older Vita Stay sends tenants with no personType. */
export interface StayTenant {
  personType?: 'resident' | 'staff';
  stayTenantId: number | null;
  stayStaffId?: number;
  role?: string | null;
  name: string;
  roomNumber: string;
  mobile: string | null;
  /** From the date of birth in Vita Stay. Null or missing when it is not on file. */
  isMinor?: boolean | null;
}

async function stayRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!env.VITA_LINK_SECRET) {
    throw new AppError(503, 'LINK_NOT_CONFIGURED', 'Set VITA_LINK_SECRET to the same value on Vita Stay and Vita Eye.');
  }
  const base = env.VITA_STAY_API_URL.replace(/\/$/, '');
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      headers: {
        Accept: 'application/json',
        'X-Vita-Link-Key': env.VITA_LINK_SECRET,
        ...(init.headers ?? {}),
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new AppError(503, 'VITA_STAY_UNREACHABLE', 'Vita Stay did not respond. Check that it is running and VITA_STAY_API_URL points at it.');
  }
  const body = (await response.json().catch(() => null)) as { message?: string; data?: T } | null;
  if (response.status === 401 || response.status === 403) {
    throw new AppError(503, 'LINK_NOT_CONFIGURED', 'Vita Stay rejected the link key. VITA_LINK_SECRET must match on both apps.');
  }
  if (response.status === 404) throw new AppError(404, 'NOT_FOUND', body?.message || 'Vita Stay hostel not found');
  if (!response.ok || body?.data == null) {
    throw new AppError(502, 'VITA_STAY_LINK', body?.message || 'Vita Stay could not share this hostel');
  }
  return body.data;
}

async function stayGet<T>(path: string): Promise<T> {
  return stayRequest<T>(path);
}

async function stayPost<T>(path: string, payload: unknown): Promise<T> {
  return stayRequest<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

/** Vita Stay sends the code to the mobile and email it already holds for this person. */
export async function sendStayEnrollOtp(code: string, mobile: string, otp: string) {
  return stayPost<{ registered: boolean; sent: boolean }>(`/api/integrations/vita-eye/${code}/enroll-otp`, { mobile, otp });
}

/** Removes the copy of the face that Vita Stay keeps. */
export async function eraseStayEnrollment(code: string, mobile: string) {
  return stayPost<{ revoked: number }>(`/api/integrations/vita-eye/${code}/enrollments/erase`, { mobile });
}

export async function lookupStayHostel(code: string): Promise<StayHostel> {
  if (!LINK_CODE.test(code)) throw AppError.validation([{ path: 'vitaStayLinkCode', message: 'Enter the 12-digit Vita Stay hostel code' }]);
  return stayGet<StayHostel>(`/api/integrations/vita-eye/${code}`);
}

export async function fetchStayTenants(code: string, q: string): Promise<StayTenant[]> {
  const query = new URLSearchParams({ q, include: 'staff' });
  return stayGet<StayTenant[]>(`/api/integrations/vita-eye/${code}/tenants?${query}`);
}

export async function fetchStayTenantByMobile(code: string, mobile: string): Promise<StayTenant | null> {
  const query = new URLSearchParams({ mobile, include: 'staff' });
  const rows = await stayGet<StayTenant[]>(`/api/integrations/vita-eye/${code}/tenants?${query}`);
  // Someone who both lives and works here can enroll as staff while they have no room yet.
  return rows.find((row) => stayPersonReady(row).ready) ?? rows[0] ?? null;
}

export async function fetchStayStaff(code: string, stayStaffId: number): Promise<StayTenant> {
  return stayGet<StayTenant>(`/api/integrations/vita-eye/${code}/staff/${stayStaffId}`);
}

export async function fetchStayTenant(code: string, stayTenantId: number): Promise<StayTenant> {
  return stayGet<StayTenant>(`/api/integrations/vita-eye/${code}/tenants/${stayTenantId}`);
}

export interface StayStanding {
  personType?: 'resident' | 'staff';
  stayTenantId: number | null;
  stayStaffId?: number;
  role?: string | null;
  name: string;
  mobile: string | null;
  roomNumber: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  reason?: string | null;
  vitaEyeRequired?: boolean;
  vitaEyeEnrolled?: boolean;
  faceInStay?: boolean;
  faceCountInStay?: number;
}

export async function fetchStayStandings(code: string): Promise<StayStanding[]> {
  const data = await stayGet<{ standings?: StayStanding[] }>(`/api/integrations/vita-eye/${code}/standings`);
  return Array.isArray(data.standings) ? data.standings : [];
}

export async function notifyStayEnrollment(code: string, payload: {
  stayTenantId?: number | null;
  mobile: string;
  name: string;
  roomNumber?: string | null;
  embedding: number[];
  modelName?: string | null;
  modelVersion?: string | null;
  faceCount?: number | null;
}) {
  return stayPost<{ recorded: boolean }>(`/api/integrations/vita-eye/${code}/enrollments`, payload);
}
