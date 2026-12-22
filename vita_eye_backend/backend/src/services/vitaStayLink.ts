import { env } from '../config/env';
import { AppError } from '../utils/errors';
import { LINK_CODE } from './vitaStayLinkCode';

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

export interface StayTenant {
  stayTenantId: number;
  name: string;
  roomNumber: string;
  mobile: string | null;
}

export const STAY_LINK_STALE = 'STAY_LINK_STALE';

async function stayGet<T>(path: string): Promise<T> {
  if (!env.VITA_LINK_SECRET) {
    throw new AppError(503, 'LINK_NOT_CONFIGURED', 'Set VITA_LINK_SECRET to the same value on Vita Stay and Vita Eye.');
  }
  const base = env.VITA_STAY_API_URL.replace(/\/$/, '');
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      headers: { Accept: 'application/json', 'X-Vita-Link-Key': env.VITA_LINK_SECRET },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new AppError(503, 'VITA_STAY_UNREACHABLE', 'Vita Stay did not respond. Check that it is running and VITA_STAY_API_URL points at it.');
  }
  const body = (await response.json().catch(() => null)) as { message?: string; data?: T; errors?: { reason?: string } | null } | null;
  if (response.status === 401 || response.status === 403) {
    throw new AppError(503, 'LINK_NOT_CONFIGURED', 'Vita Stay rejected the link key. VITA_LINK_SECRET must match on both apps.');
  }
  if (response.status === 404 && body?.errors?.reason === 'link_code_unknown') {
    throw new AppError(409, STAY_LINK_STALE, 'Vita Stay no longer recognises this hostel\'s link code.');
  }
  if (response.status === 404) throw new AppError(404, 'NOT_FOUND', body?.message || 'Vita Stay hostel not found');
  if (!response.ok || body?.data == null) {
    throw new AppError(502, 'VITA_STAY_LINK', body?.message || 'Vita Stay could not share this hostel');
  }
  return body.data;
}

export async function lookupStayHostel(code: string): Promise<StayHostel> {
  if (!LINK_CODE.test(code)) throw AppError.validation([{ path: 'vitaStayLinkCode', message: 'Enter the 12-digit Vita Stay hostel code' }]);
  return stayGet<StayHostel>(`/api/integrations/vita-eye/${code}`);
}

export async function lookupStayHostelById(hostelId: number): Promise<StayHostel & { linkCode: string }> {
  return stayGet<StayHostel & { linkCode: string }>(`/api/integrations/vita-eye/hostels/${hostelId}`);
}

export async function fetchStayTenants(code: string, q: string): Promise<StayTenant[]> {
  const query = new URLSearchParams({ q });
  return stayGet<StayTenant[]>(`/api/integrations/vita-eye/${code}/tenants?${query}`);
}

/** Exact 10-digit mobile lookup for QR self-enrollment (scoped to one hostel code). */
export async function fetchStayTenantsByMobile(code: string, mobile: string): Promise<StayTenant[]> {
  const query = new URLSearchParams({ mobile });
  return stayGet<StayTenant[]>(`/api/integrations/vita-eye/${code}/tenants?${query}`);
}

export interface StayStandingRow {
  stayTenantId: number;
  name: string;
  mobile: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
  reason: string | null;
}

export async function fetchStayStandings(code: string): Promise<StayStandingRow[]> {
  const data = await stayGet<{ standings: StayStandingRow[] }>(`/api/integrations/vita-eye/${code}/standings`);
  return Array.isArray(data.standings) ? data.standings : [];
}

export async function fetchStayTenant(code: string, stayTenantId: number): Promise<StayTenant> {
  return stayGet<StayTenant>(`/api/integrations/vita-eye/${code}/tenants/${stayTenantId}`);
}
