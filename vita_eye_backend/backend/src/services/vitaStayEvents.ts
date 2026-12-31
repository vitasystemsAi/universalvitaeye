import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { env } from '../config/env';
import { Organization } from '../models/Organization';
import { RegisteredPerson } from '../models/Person';
import { AppError } from '../utils/errors';
import { timingSafeEqualStr } from '../utils/crypto';
import { eraseFaceIfLeft } from './faceErase.service';
import { bumpGalleryVersion } from './gallery.service';
import { syncPolicyToStreams } from './ingestion.service';
import { rememberSuspension } from './suspensionReason';
import { runInTenant } from './tenancy.service';
import { stayPlace } from './vitaStayLinkCode';
import { logger } from '../config/logger';

const EVENT_TYPES = new Set([
  'tenant.created',
  'tenant.updated',
  'tenant.inactive',
  'tenant.moved_out',
  'staff.changed',
  'gate.access_changed',
  'gate.exemption_granted',
  'gate.exemption_expired',
]);

const MAX_SKEW_MS = 5 * 60 * 1000;

type StayEvent = {
  id?: string;
  type?: string;
  hostelId?: number;
  hostelCode?: string | null;
  tenant?: {
    stayTenantId?: number;
    name?: string;
    roomNumber?: string;
    mobile?: string | null;
    previousMobile?: string | null;
    status?: string;
  };
  staff?: {
    stayStaffId?: number;
    name?: string;
    role?: string | null;
    mobile?: string | null;
    previousMobile?: string | null;
    status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE';
    reason?: string | null;
  };
  gate?: {
    access?: string;
    holdReason?: string | null;
    exemptionUntil?: string | null;
  };
};

const digest = (secret: string, timestamp: string, rawBody: string) => crypto
  .createHmac('sha256', secret)
  .update(`${timestamp}.${rawBody}`)
  .digest('hex');

export function verifyStaySignature(rawBody: string, timestamp: string, signatureHeader: string) {
  const secret = String(env.VITA_LINK_SECRET || '').trim();
  if (!secret) throw new AppError(503, 'LINK_NOT_CONFIGURED', 'Set VITA_LINK_SECRET to the same value on Vita Stay and Vita Eye.');
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Vita Stay event timestamp is missing or too old');
  }
  const got = String(signatureHeader || '').replace(/^sha256=/i, '').trim();
  const expected = digest(secret, String(timestamp), rawBody);
  if (!got || !timingSafeEqualStr(got, expected)) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Vita Stay event signature rejected');
  }
}

const digits = (value: string | null | undefined) => {
  const raw = String(value || '').replace(/\D/g, '');
  const ten = raw.length >= 10 ? raw.slice(-10) : '';
  return /^\d{10}$/.test(ten) ? ten : null;
};

const statusOf = (event: StayEvent): 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | null => {
  if (event.type === 'tenant.inactive' || event.type === 'tenant.moved_out') return 'INACTIVE';
  if (event.gate?.access === 'removed') return 'INACTIVE';
  if (event.gate?.access === 'hold' && event.type !== 'gate.exemption_granted') return 'SUSPENDED';
  if (event.type === 'gate.exemption_granted' || event.gate?.access === 'open') return 'ACTIVE';
  if (event.tenant?.status === 'inactive' || event.tenant?.status === 'moved_out') return 'INACTIVE';
  return null;
};

async function galleryChanged(organizationId: string) {
  try {
    const version = await bumpGalleryVersion(organizationId);
    await syncPolicyToStreams(organizationId, version);
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Gallery version bump/sync failed after Stay event');
  }
}

const STAFF_STATUSES = ['ACTIVE', 'SUSPENDED', 'INACTIVE'] as const;

/** Vita Stay works out the standing of its staff, so it is applied as sent. */
async function applyStaffChange(organizationId: string, code: string | null, staff: StayEvent['staff']) {
  const mobile = digits(staff?.mobile);
  const previousMobile = digits(staff?.previousMobile);
  if (!staff || (!mobile && !previousMobile)) return { accepted: true, matched: false, reason: 'staff_mobile_missing' };
  return runInTenant(organizationId, async () => {
    const find = (referenceId: string | null) => (referenceId
      ? RegisteredPerson.findOne({ where: { organizationId, referenceId } })
      : Promise.resolve(null));
    // The new mobile may already have its own record; only an unused one is moved onto the old record.
    const person = (await find(mobile)) ?? (await find(previousMobile));
    if (!person) return { accepted: true, matched: false, reason: 'person_not_enrolled' };
    const patch: { personName?: string; department?: string; referenceId?: string; status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE'; statusChangedAt?: Date } = {
      department: stayPlace({ personType: 'staff', role: staff.role }),
    };
    if (staff.name) patch.personName = String(staff.name).slice(0, 160);
    if (mobile && person.referenceId !== mobile) patch.referenceId = mobile;
    const status = STAFF_STATUSES.find((value) => value === staff.status);
    if (status && person.status !== status) {
      patch.status = status;
      patch.statusChangedAt = new Date();
    }
    await person.update(patch);
    await rememberSuspension(person.id, status, staff.reason);
    if (patch.status) await galleryChanged(organizationId);
    // Not awaited: it calls Vita Stay, which is waiting for this answer.
    if (status === 'INACTIVE') void eraseFaceIfLeft(code, person, { goneIfMissing: true });
    return { accepted: true, matched: true, personId: person.id, status: patch.status || person.status };
  });
}

export async function applyStayEvent(event: StayEvent) {
  if (!event?.type || !EVENT_TYPES.has(event.type)) {
    throw AppError.validation([{ path: 'type', message: 'Unknown Vita Stay event type' }]);
  }
  if (!env.BACKGROUND_SYNC_ENABLED) return { accepted: true, matched: false, reason: 'sync_disabled' };
  const org = await Organization.findOne({
    where: {
      [Op.or]: [
        ...(event.hostelId ? [{ vitaStayHostelId: event.hostelId }] : []),
        ...(event.hostelCode ? [{ vitaStayLinkCode: event.hostelCode }] : []),
      ],
    },
  });
  if (!org) return { accepted: true, matched: false, reason: 'hostel_not_linked' };

  if (event.type === 'staff.changed') return applyStaffChange(org.id, org.vitaStayLinkCode, event.staff);

  const mobile = digits(event.tenant?.mobile);
  const previousMobile = digits(event.tenant?.previousMobile);
  if (!mobile && !previousMobile) return { accepted: true, matched: false, reason: 'tenant_mobile_missing' };

  return runInTenant(org.id, async () => {
    const mobiles = [...new Set([mobile, previousMobile].filter((value): value is string => Boolean(value)))];
    const person = await RegisteredPerson.findOne({
      where: { organizationId: org.id, referenceId: { [Op.in]: mobiles } },
    });
    if (!person) return { accepted: true, matched: false, reason: 'person_not_enrolled' };

    const patch: { personName?: string; department?: string | null; referenceId?: string; status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE'; statusChangedAt?: Date } = {};
    if (event.tenant?.name) patch.personName = String(event.tenant.name).slice(0, 160);
    if (event.tenant?.roomNumber !== undefined) patch.department = String(event.tenant.roomNumber || '').slice(0, 120) || null;
    if (mobile && person.referenceId !== mobile) patch.referenceId = mobile;
    const nextStatus = statusOf(event);
    if (nextStatus && person.status !== nextStatus) {
      patch.status = nextStatus;
      patch.statusChangedAt = new Date();
    }
    if (Object.keys(patch).length) await person.update(patch);
    await rememberSuspension(person.id, nextStatus, event.gate?.holdReason);
    if (patch.status) await galleryChanged(org.id);
    if (nextStatus === 'INACTIVE') void eraseFaceIfLeft(org.vitaStayLinkCode, person);
    return { accepted: true, matched: true, personId: person.id, status: patch.status || person.status };
  });
}
