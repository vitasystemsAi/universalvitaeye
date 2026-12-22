import crypto from 'node:crypto';
import { Organization, RegisteredPerson, FaceTemplate } from '../models';
import { redis } from '../config/redis';
import type { FeatureKey } from '../config/features';
import type { Permission } from '../config/rbac';
import { AppError } from '../utils/errors';
import type { AuthContext } from '../types/auth';
import { LINK_CODE, mobileDigits, stayTenantReady } from './vitaStayLinkCode';
import { fetchStayTenantsByMobile, lookupStayHostel } from './vitaStayLink';
import * as persons from './persons.service';
import { guidePose, type PoseTarget } from './ai.client';

const SESSION_TTL_SEC = 30 * 60;
const CONSENT_FORM_VERSION = 'QR-SELF-v1';
const redisKey = (token: string) => `vita:public-enroll:${token}`;

export interface PublicEnrollSession {
  token: string;
  organizationId: string;
  linkCode: string;
  hostelName: string;
  stayTenantId: number;
  mobile: string;
  name: string;
  roomNumber: string;
  personId: string | null;
  stage: 'identified' | 'confirmed' | 'completed';
}

function selfCtx(organizationId: string): AuthContext {
  // Self-serve QR enroll has no staff user; enrolledBy / audit userId stay null at runtime.
  return {
    userId: null as unknown as string,
    organizationId,
    name: 'QR self-enrollment',
    email: '',
    role: 'SECURITY_ADMIN',
    permissions: new Set<Permission>(['persons:view', 'persons:manage', 'persons:enroll']),
    features: new Set<FeatureKey>(),
    siteScope: null,
    sessionId: null,
    impersonatedBy: null,
  };
}

async function saveSession(session: PublicEnrollSession) {
  await redis.set(redisKey(session.token), JSON.stringify(session), 'EX', SESSION_TTL_SEC);
}

async function loadSession(token: string): Promise<PublicEnrollSession> {
  if (!/^[a-f0-9]{32}$/.test(token)) throw AppError.unauthenticated('Enrollment session expired. Scan the QR code again.');
  const raw = await redis.get(redisKey(token));
  if (!raw) throw AppError.unauthenticated('Enrollment session expired. Scan the QR code again.');
  return JSON.parse(raw) as PublicEnrollSession;
}

async function orgForCode(code: string) {
  if (!LINK_CODE.test(code)) throw AppError.validation([{ path: 'code', message: 'Invalid hostel QR code' }]);
  const org = await Organization.findOne({ where: { vitaStayLinkCode: code, status: 'ACTIVE' } });
  if (!org) {
    throw new AppError(
      404,
      'HOSTEL_NOT_LINKED',
      'This hostel QR is not linked to Vita Eye yet. Ask the desk to finish the Vita Eye link.',
    );
  }
  return org;
}

export async function hostelForCode(code: string) {
  const org = await orgForCode(code);
  let stayName = org.vitaStayHostelName || org.name;
  try {
    const stay = await lookupStayHostel(code);
    stayName = stay.name || stayName;
  } catch {
    // Org link is enough to open the page; Stay name is best-effort.
  }
  return {
    code,
    hostelName: stayName,
    organizationName: org.name,
    consentFormVersion: CONSENT_FORM_VERSION,
  };
}

export async function lookupByMobile(code: string, mobileRaw: string, ip: string | null) {
  const org = await orgForCode(code);
  const mobile = mobileDigits(mobileRaw);
  if (!mobile) throw AppError.validation([{ path: 'mobile', message: 'Enter a valid 10-digit mobile number' }]);

  const tenants = await fetchStayTenantsByMobile(code, mobile);
  const tenant = tenants[0];
  if (!tenant) {
    throw new AppError(404, 'TENANT_NOT_FOUND', 'No active tenant with that mobile number was found in this hostel.');
  }

  const gate = stayTenantReady(tenant.mobile, tenant.roomNumber);
  if (!gate.ready) {
    throw AppError.conflict(gate.blockedReason || 'This tenant cannot enroll yet. Ask the desk to update the room or mobile.');
  }

  const existing = await RegisteredPerson.findOne({
    where: { organizationId: org.id, referenceId: mobile },
    include: [{ model: FaceTemplate, as: 'templates', attributes: ['id'] }],
  });

  if (existing && existing.enrollmentStatus === 'ENROLLED' && (existing.templates?.length ?? 0) > 0) {
    return {
      status: 'already_enrolled' as const,
      hostelName: org.vitaStayHostelName || org.name,
      tenant: {
        name: existing.personName,
        roomNumber: existing.department || tenant.roomNumber || '',
        mobile,
      },
      enrolledAt: existing.consentRecordedAt || existing.updatedAt,
    };
  }

  const token = crypto.randomBytes(16).toString('hex');
  const session: PublicEnrollSession = {
    token,
    organizationId: org.id,
    linkCode: code,
    hostelName: org.vitaStayHostelName || org.name,
    stayTenantId: tenant.stayTenantId,
    mobile,
    name: tenant.name,
    roomNumber: tenant.roomNumber.trim(),
    personId: existing?.id ?? null,
    stage: 'identified',
  };
  await saveSession(session);

  void ip; // reserved for future audit of lookup attempts
  return {
    status: 'ready' as const,
    sessionToken: token,
    hostelName: session.hostelName,
    tenant: {
      name: session.name,
      roomNumber: session.roomNumber,
      mobile,
    },
    pendingPersonId: existing?.id ?? null,
  };
}

export async function confirmIdentity(token: string, confirmedName: boolean, ip: string | null) {
  const session = await loadSession(token);
  if (session.stage === 'completed') {
    throw AppError.conflict('Enrollment is already complete for this session.');
  }
  if (!confirmedName) {
    throw AppError.validation([{ path: 'confirmedName', message: 'Confirm that this name is you before continuing' }]);
  }

  if (!session.personId) {
    const created = await persons.createPerson(
      selfCtx(session.organizationId),
      { personName: session.name, referenceId: session.mobile, department: session.roomNumber },
      ip,
    );
    session.personId = created.id;
  }

  session.stage = 'confirmed';
  await saveSession(session);

  const person = await persons.getPerson(selfCtx(session.organizationId), session.personId);
  return {
    sessionToken: session.token,
    hostelName: session.hostelName,
    tenant: { name: session.name, roomNumber: session.roomNumber, mobile: session.mobile },
    person: {
      id: person.id,
      personName: person.personName,
      referenceId: person.referenceId,
      department: person.department,
      enrollmentStatus: person.enrollmentStatus,
      templateCount: person.templateCount,
    },
    consentFormVersion: CONSENT_FORM_VERSION,
  };
}

export async function poseGuide(token: string, image: Buffer, mimeType: string, target: PoseTarget) {
  await loadSession(token);
  return guidePose(image, mimeType || 'image/jpeg', target);
}

export async function enrollFaces(
  token: string,
  files: persons.EnrollFile[],
  consent: {
    identityConfirmed: boolean;
    biometricConsent: boolean;
    purposeConsent: boolean;
    privacyAcknowledged: boolean;
  },
  ip: string | null,
) {
  const session = await loadSession(token);
  if (session.stage === 'completed') throw AppError.conflict('Enrollment is already complete.');
  if (!session.personId || session.stage !== 'confirmed') {
    throw AppError.badRequest('Confirm your identity before capturing your face.');
  }
  if (!consent.identityConfirmed || !consent.biometricConsent || !consent.purposeConsent || !consent.privacyAcknowledged) {
    throw AppError.validation([{ path: 'consent', message: 'Accept every consent checkbox to finish enrollment' }]);
  }

  const result = await persons.enroll(
    selfCtx(session.organizationId),
    session.personId,
    files,
    {
      legalBasis: 'CONSENT',
      consentReference: `${CONSENT_FORM_VERSION}:${session.linkCode}:${session.mobile}`,
      replaceExisting: false,
    },
    ip,
  );

  session.stage = 'completed';
  await saveSession(session);

  return {
    status: 'completed' as const,
    hostelName: session.hostelName,
    tenant: { name: session.name, roomNumber: session.roomNumber, mobile: session.mobile },
    person: result.person,
    results: result.results,
    consentFormVersion: CONSENT_FORM_VERSION,
  };
}

export async function sessionStatus(token: string) {
  const session = await loadSession(token);
  return {
    stage: session.stage,
    hostelName: session.hostelName,
    tenant: { name: session.name, roomNumber: session.roomNumber, mobile: session.mobile },
    personId: session.personId,
    consentFormVersion: CONSENT_FORM_VERSION,
  };
}
