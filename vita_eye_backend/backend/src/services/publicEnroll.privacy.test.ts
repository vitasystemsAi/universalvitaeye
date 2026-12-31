import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  person: null as Record<string, unknown> | null,
  tenant: {} as Record<string, unknown>,
  request: null as { createdAt: Date } | null,
  enroll: vi.fn(async () => ({ results: [{ accepted: true }] })),
  createPerson: vi.fn(async () => ({ id: 'p1' })),
  audit: vi.fn(),
  notify: vi.fn(),
}));
vi.mock('../config/env', () => ({ env: { PUBLIC_APP_URL: 'http://eye.test' } }));
vi.mock('../models', () => ({
  AuditLog: { findOne: async () => h.request },
  Organization: { findOne: async () => ({ id: 'org', status: 'ACTIVE', name: 'PG' }) },
  RegisteredPerson: { findOne: async () => h.person, findByPk: async () => ({ id: 'p1', status: 'ACTIVE' }) },
  sequelize: { transaction: async (fn: (t: unknown) => unknown) => fn({}) },
}));
vi.mock('./audit.service', () => ({ audit: h.audit }));
vi.mock('./notifications.service', () => ({ notifyPrivacyAdmins: h.notify }));
vi.mock('./enrollAccess.service', () => ({
  requestEnrollOtp: vi.fn(),
  verifyEnrollOtp: async () => ({ mobile: '9876543210', token: 'tok' }),
  verifiedMobile: async (_code: string, token: string) => {
    if (token !== 'tok') throw Object.assign(new Error('expired'), { code: 'ENROLL_SESSION_EXPIRED' });
    return '9876543210';
  },
}));
vi.mock('./vitaStayLink', () => ({ lookupStayHostel: async () => ({ name: 'Test PG' }), fetchStayTenantByMobile: async () => h.tenant }));
vi.mock('./persons.service', () => ({ enroll: h.enroll, createPerson: h.createPerson }));
vi.mock('./tenancy.service', () => ({ runInTenant: (_id: string, fn: () => unknown) => fn() }));
vi.mock('./ai.client', () => ({ policyFrom: vi.fn() }));
vi.mock('./settings.service', () => ({ getSettings: vi.fn() }));

import { requestPublicDeletion, submitPublicEnroll, verifyPublicTenant } from './publicEnroll.service';

const CODE = '123456789012';
const files = ['straight', 'left', 'right'].map((pose) => ({ buffer: Buffer.from(pose), mimetype: 'image/jpeg', originalname: pose, pose })) as never;
const codeOf = (p: Promise<unknown>) => p.then(() => null, (e: { code: string }) => e.code);

beforeEach(() => {
  vi.clearAllMocks();
  h.person = null;
  h.request = null;
  h.tenant = { name: 'Asha', roomNumber: '101', mobile: '9876543210', isMinor: false };
});

describe('self-enrollment', () => {
  it('needs a verified mobile', async () => {
    expect(await codeOf(submitPublicEnroll(CODE, 'nope', files, null))).toBe('ENROLL_SESSION_EXPIRED');
    expect(h.enroll).not.toHaveBeenCalled();
  });

  it('stores nothing for someone under 18', async () => {
    h.tenant.isMinor = true;
    expect(await verifyPublicTenant(CODE, '9876543210', '123456')).toMatchObject({ isMinor: true });
    expect(await codeOf(submitPublicEnroll(CODE, 'tok', files, null))).toBe('GUARDIAN_CONSENT_REQUIRED');
    expect(h.createPerson).not.toHaveBeenCalled();
    expect(h.enroll).not.toHaveBeenCalled();
  });

  it('enrolls an adult and records which notice they saw', async () => {
    expect(await submitPublicEnroll(CODE, 'tok', files, null)).toMatchObject({ enrolled: true, accepted: 1 });
    const consent = (h.enroll.mock.calls as unknown[][])[0][3] as { consentReference: string };
    expect(consent.consentReference).toMatch(/^tenant-self-enroll:9876543210:otp:18\+:notice-/);
  });
});

describe('someone who left and came back', () => {
  const returning = (status: string, enrollmentStatus: string) => ({
    id: 'p1', status, enrollmentStatus, async update(patch: object) { Object.assign(this, patch); },
  });

  it('enrolls again, with fresh consent', async () => {
    h.person = returning('INACTIVE', 'REVOKED');
    expect(await submitPublicEnroll(CODE, 'tok', files, null)).toMatchObject({ enrolled: true });
    expect(h.person).toMatchObject({ status: 'ACTIVE', department: '101' });
    expect(h.createPerson).not.toHaveBeenCalled();
  });

  it('does not let a suspended person back in this way', async () => {
    h.person = returning('SUSPENDED', 'REVOKED');
    await expect(submitPublicEnroll(CODE, 'tok', files, null)).rejects.toThrow(/not active/);
    expect(h.enroll).not.toHaveBeenCalled();
  });
});

describe('deletion request', () => {
  const enrolled = { id: 'p1', organizationId: 'org', personName: 'Asha', department: '101', enrollmentStatus: 'ENROLLED' };

  it('is saved and sent to the administrators once', async () => {
    h.person = enrolled;
    expect(await requestPublicDeletion(CODE, 'tok', null)).toMatchObject({ alreadyRequested: false });
    expect(h.audit.mock.calls[0][0]).toMatchObject({ action: 'FACE_DELETION_REQUESTED', entityId: 'p1' });
    expect(h.notify).toHaveBeenCalledTimes(1);
    h.request = { createdAt: new Date() };
    expect(await requestPublicDeletion(CODE, 'tok', null)).toMatchObject({ alreadyRequested: true });
    expect(h.audit).toHaveBeenCalledTimes(1);
  });

  it('needs a verified mobile and a face on file', async () => {
    h.person = enrolled;
    expect(await codeOf(requestPublicDeletion(CODE, 'nope', null))).toBe('ENROLL_SESSION_EXPIRED');
    h.person = null;
    expect(await codeOf(requestPublicDeletion(CODE, 'tok', null))).toBe('NO_FACE_ON_FILE');
    expect(h.audit).not.toHaveBeenCalled();
  });

  it('does not claim success when the request was not saved', async () => {
    h.person = enrolled;
    h.audit.mockRejectedValueOnce(new Error('db down'));
    await expect(requestPublicDeletion(CODE, 'tok', null)).rejects.toThrow('db down');
    expect(h.notify).not.toHaveBeenCalled();
  });
});
