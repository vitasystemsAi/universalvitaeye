import { Organization, RegisteredPerson } from '../models';
import type { AuthContext } from '../types/auth';
import { MAX_ENROLL_FACES, REQUIRED_POSES } from '../utils/enrollPose';
import { AppError } from '../utils/errors';
import { requestDeletion } from './deletionRequest.service';
import { requestEnrollOtp, verifiedMobile, verifyEnrollOtp } from './enrollAccess.service';
import { lookupStayHostel, fetchStayTenantByMobile } from './vitaStayLink';
import { LINK_CODE, mobileDigits, stayPersonReady, stayPlace } from './vitaStayLinkCode';
import { createPerson, enroll, type EnrollFile } from './persons.service';
import { runInTenant } from './tenancy.service';
import { policyFrom, type RecognitionPolicy } from './ai.client';
import { getSettings } from './settings.service';

export interface PublicEnrollOrg {
  organizationId: string;
  hostelName: string;
  linkCode: string;
}

function publicCtx(organizationId: string): AuthContext {
  return {
    userId: null as unknown as string,
    organizationId,
    name: 'Self-enrollment',
    email: '',
    role: 'PREVIEW',
    permissions: new Set(),
    features: new Set(),
    siteScope: null,
    sessionId: null,
    impersonatedBy: null,
  };
}

export async function resolvePublicEnrollOrg(code: string): Promise<PublicEnrollOrg> {
  if (!LINK_CODE.test(code)) throw new AppError(404, 'ENROLL_LINK_UNKNOWN', 'This enrollment link is not active.');
  const org = await Organization.findOne({ where: { vitaStayLinkCode: code } });
  if (!org || org.status !== 'ACTIVE') {
    throw new AppError(404, 'ENROLL_LINK_UNKNOWN', 'This enrollment link is not active.');
  }
  let hostelName = org.vitaStayHostelName || org.name;
  try {
    const stay = await lookupStayHostel(code);
    if (stay.name) hostelName = stay.name;
  } catch (err) {
    if (err instanceof AppError && err.status === 404) {
      throw new AppError(404, 'ENROLL_LINK_UNKNOWN', 'This enrollment link is not active.');
    }
    // The QR page can still open from the Eye hostel record when Stay is briefly down.
  }
  return { organizationId: org.id, hostelName, linkCode: code };
}

/** Version of the notice shown beside the consent box. Change it when that wording changes. */
export const ENROLL_NOTICE_VERSION = '2026-12';

/** What the page tells people about this hostel before they consent. */
export async function publicEnrollInfo(code: string) {
  const org = await resolvePublicEnrollOrg(code);
  const { retention } = await runInTenant(org.organizationId, () => getSettings(org.organizationId));
  return {
    hostelName: org.hostelName,
    linkCode: org.linkCode,
    retention: { evidenceDays: retention.evidenceDays, eventDays: retention.eventDays },
  };
}

export async function sendPublicEnrollOtp(code: string, mobile: string) {
  await resolvePublicEnrollOrg(code);
  return requestEnrollOtp(code, mobile);
}

const POLICY_TTL_MS = 60_000;
const policyCache = new Map<string, { at: number; policy: RecognitionPolicy }>();

/**
 * The hostel's own limits for the live guide, so it judges a photo exactly as submit will.
 * The guide polls about every 750 ms, so this skips the Vita Stay lookup and is cached.
 */
export async function publicEnrollPolicy(code: string): Promise<RecognitionPolicy> {
  const hit = policyCache.get(code);
  if (hit && Date.now() - hit.at < POLICY_TTL_MS) return hit.policy;
  const org = await Organization.findOne({ where: { vitaStayLinkCode: code } });
  if (!org || org.status !== 'ACTIVE') {
    throw new AppError(404, 'ENROLL_LINK_UNKNOWN', 'This enrollment link is not active.');
  }
  const policy = policyFrom(await runInTenant(org.id, () => getSettings(org.id)));
  policyCache.set(code, { at: Date.now(), policy });
  return policy;
}

async function stayTenantForMobile(code: string, mobileRaw: string) {
  const mobile = mobileDigits(mobileRaw);
  if (!mobile) throw AppError.validation([{ path: 'mobile', message: 'Enter the 10-digit mobile registered at the hostel' }]);
  const tenant = await fetchStayTenantByMobile(code, mobile);
  if (!tenant) throw new AppError(404, 'TENANT_NOT_FOUND', 'This mobile is not registered at this hostel. Use the number given at SkyIn / the hostel.');
  const gate = stayPersonReady(tenant);
  if (!gate.ready) throw AppError.validation([{ path: 'mobile', message: gate.blockedReason || 'This person cannot enroll yet' }]);
  return { mobile, tenant };
}

export async function verifyPublicTenant(code: string, mobileRaw: string, otp: string) {
  const org = await resolvePublicEnrollOrg(code);
  const { mobile: checked, token } = await verifyEnrollOtp(code, mobileRaw, otp);
  const { mobile, tenant } = await stayTenantForMobile(code, checked);
  return runInTenant(org.organizationId, async () => {
    const person = await RegisteredPerson.findOne({
      where: { organizationId: org.organizationId, referenceId: mobile },
      attributes: ['id', 'personName', 'enrollmentStatus', 'status'],
    });
    const alreadyEnrolled = person?.enrollmentStatus === 'ENROLLED' && person.status === 'ACTIVE';
    return {
      hostelName: org.hostelName,
      name: tenant.name,
      personType: tenant.personType ?? 'resident',
      role: tenant.role ?? null,
      roomNumber: tenant.roomNumber,
      mobile,
      alreadyEnrolled,
      isMinor: tenant.isMinor ?? null,
      token,
    };
  });
}

export async function submitPublicEnroll(
  code: string,
  token: string,
  files: EnrollFile[],
  ip: string | null,
) {
  if (files.length < REQUIRED_POSES.length || files.length > MAX_ENROLL_FACES) {
    throw AppError.validation([{ path: 'images', message: 'Capture the straight, left and right face angles before finishing' }]);
  }
  const org = await resolvePublicEnrollOrg(code);
  const { mobile, tenant } = await stayTenantForMobile(code, await verifiedMobile(code, token));
  if (tenant.isMinor) {
    throw new AppError(422, 'GUARDIAN_CONSENT_REQUIRED', 'You are under 18, so a parent or guardian must give consent. Ask them to come with you to the hostel office.');
  }
  return runInTenant(org.organizationId, async () => {
    const ctx = publicCtx(org.organizationId);
    let person = await RegisteredPerson.findOne({
      where: { organizationId: org.organizationId, referenceId: mobile },
    });
    if (person?.enrollmentStatus === 'ENROLLED' && person.status === 'ACTIVE') {
      throw new AppError(409, 'ALREADY_ENROLLED', 'You are already enrolled. You do not need to register your face again.');
    }
    if (!person) {
      const created = await createPerson(ctx, { personName: tenant.name, referenceId: mobile, department: stayPlace(tenant) }, ip, { fromStay: true });
      person = await RegisteredPerson.findByPk(created.id);
    }
    if (!person) throw AppError.notFound('Person');
    // Back after leaving: the old face is already gone, and Vita Stay has just confirmed the new stay.
    if (person.status === 'INACTIVE' && person.enrollmentStatus === 'REVOKED') {
      await person.update({ status: 'ACTIVE', statusChangedAt: new Date(), personName: tenant.name, department: stayPlace(tenant) });
    }
    if (person.status !== 'ACTIVE') throw AppError.badRequest('This registration is not active. Ask the hostel office for help.');
    const result = await enroll(
      ctx,
      person.id,
      files,
      { legalBasis: 'CONSENT', consentReference: `${tenant.personType === 'staff' ? 'staff' : 'tenant'}-self-enroll:${mobile}:otp:18+:notice-${ENROLL_NOTICE_VERSION}`, replaceExisting: false, requireAngles: true },
      ip,
    );
    return {
      hostelName: org.hostelName,
      name: tenant.name,
      enrolled: true,
      accepted: result.results.filter((row) => row.accepted).length,
    };
  });
}

export async function requestPublicDeletion(code: string, token: string, ip: string | null) {
  const org = await resolvePublicEnrollOrg(code);
  const mobile = await verifiedMobile(code, token);
  return runInTenant(org.organizationId, () => requestDeletion(org.organizationId, mobile, ip));
}
