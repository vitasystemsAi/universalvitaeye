import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { env } from '../config/env';
import { Organization } from '../models/Organization';
import { RegisteredPerson } from '../models/Person';
import { AppError } from '../utils/errors';
import { timingSafeEqualStr } from '../utils/crypto';

const EVENT_TYPES = new Set([
  'tenant.created',
  'tenant.updated',
  'tenant.inactive',
  'tenant.moved_out',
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
    status?: string;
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

const statusOf = (event: StayEvent): 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | null => {
  if (event.type === 'tenant.inactive' || event.type === 'tenant.moved_out') return 'INACTIVE';
  if (event.gate?.access === 'removed') return 'INACTIVE';
  if (event.gate?.access === 'hold' && event.type !== 'gate.exemption_granted') return 'SUSPENDED';
  if (event.type === 'gate.exemption_granted' || event.gate?.access === 'open') return 'ACTIVE';
  if (event.tenant?.status === 'inactive' || event.tenant?.status === 'moved_out') return 'INACTIVE';
  if (event.type === 'tenant.created' || event.type === 'tenant.updated') return 'ACTIVE';
  return null;
};

export async function applyStayEvent(event: StayEvent) {
  if (!event?.type || !EVENT_TYPES.has(event.type)) {
    throw AppError.validation([{ path: 'type', message: 'Unknown Vita Stay event type' }]);
  }
  const org = await Organization.findOne({
    where: {
      [Op.or]: [
        ...(event.hostelId ? [{ vitaStayHostelId: event.hostelId }] : []),
        ...(event.hostelCode ? [{ vitaStayLinkCode: event.hostelCode }] : []),
      ],
    },
  });
  if (!org) return { accepted: true, matched: false, reason: 'hostel_not_linked' };

  const mobile = String(event.tenant?.mobile || '').replace(/\D/g, '').slice(-10);
  if (!/^\d{10}$/.test(mobile)) return { accepted: true, matched: false, reason: 'tenant_mobile_missing' };

  const person = await RegisteredPerson.findOne({
    where: { organizationId: org.id, referenceId: mobile },
  });
  if (!person) return { accepted: true, matched: false, reason: 'person_not_enrolled' };

  const patch: { personName?: string; department?: string | null; status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE'; statusChangedAt?: Date } = {};
  if (event.tenant?.name) patch.personName = String(event.tenant.name).slice(0, 160);
  if (event.tenant?.roomNumber !== undefined) patch.department = String(event.tenant.roomNumber || '').slice(0, 120) || null;
  const nextStatus = statusOf(event);
  if (nextStatus && person.status !== nextStatus) {
    patch.status = nextStatus;
    patch.statusChangedAt = new Date();
  }
  if (Object.keys(patch).length) await person.update(patch);
  return { accepted: true, matched: true, personId: person.id, status: patch.status || person.status };
}
