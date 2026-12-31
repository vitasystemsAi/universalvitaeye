import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ people: [] as any[], stay: null as any, create: vi.fn(), enroll: vi.fn(), erase: vi.fn(), bump: vi.fn(async () => 'v2'), org: { id: 'org', name: 'PG', status: 'ACTIVE', vitaStayLinkCode: '123456789012' } }));
const find = vi.hoisted(() => async ({ where }: any) => h.people.find((p) => p.referenceId === where.referenceId) ?? null);

vi.mock('../config/env', () => ({ env: { BACKGROUND_SYNC_ENABLED: true } }));
vi.mock('../config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../models', () => ({ Organization: { findOne: async () => h.org }, RegisteredPerson: { findOne: find, findByPk: async (id: string) => h.people.find((p) => p.id === id) ?? null } }));
vi.mock('../models/Organization', () => ({ Organization: { findOne: async () => h.org } }));
vi.mock('../models/Person', () => ({ RegisteredPerson: { findOne: find } }));
vi.mock('./gallery.service', () => ({ bumpGalleryVersion: h.bump }));
vi.mock('./ingestion.service', () => ({ syncPolicyToStreams: vi.fn() }));
vi.mock('./suspensionReason', () => ({ rememberSuspension: vi.fn() }));
vi.mock('./tenancy.service', () => ({ runInTenant: (_id: string, fn: () => unknown) => fn() }));
vi.mock('./settings.service', () => ({ getSettings: vi.fn() }));
vi.mock('./ai.client', () => ({ policyFrom: vi.fn() }));
vi.mock('./vitaStayLink', () => ({ lookupStayHostel: async () => ({ name: 'PG' }), fetchStayTenantByMobile: async () => h.stay }));
vi.mock('./deletionRequest.service', () => ({ requestDeletion: vi.fn() }));
vi.mock('./enrollAccess.service', () => ({
  requestEnrollOtp: vi.fn(),
  verifyEnrollOtp: async () => ({ mobile: '9000000001', token: 'tok' }),
  verifiedMobile: async () => '9000000001',
}));
vi.mock('./faceErase.service', () => ({ eraseFaceIfLeft: h.erase }));
vi.mock('./persons.service', () => ({ createPerson: h.create, enroll: h.enroll }));

import { verifyPublicTenant, submitPublicEnroll } from './publicEnroll.service';
import { applyStayEvent } from './vitaStayEvents';
import { isStaffPlace, stayPersonReady, stayPlace } from './vitaStayLinkCode';

const person = (id: string, referenceId: string, status = 'ACTIVE') => ({
  id, referenceId, status, enrollmentStatus: 'ENROLLED', department: 'Staff · Cook', async update(patch: object) { Object.assign(this, patch); },
});
const cook = { personType: 'staff', stayTenantId: null, stayStaffId: 7, name: 'Ravi', role: 'Cook', roomNumber: '', mobile: '9000000001' };
const files = ['STRAIGHT', 'LEFT', 'RIGHT'].map((pose) => ({ buffer: Buffer.from('x'), mimetype: 'image/jpeg', originalname: pose, pose })) as any;
const changed = (staff: object) => applyStayEvent({ type: 'staff.changed', hostelId: 1, staff });

beforeEach(() => {
  vi.clearAllMocks();
  h.people = [];
  h.stay = cook;
  h.enroll.mockResolvedValue({ results: [{ accepted: true }, { accepted: true }, { accepted: true }] });
  h.create.mockImplementation(async (_ctx: unknown, input: any) => {
    h.people.push({ ...person('new', input.referenceId), enrollmentStatus: 'PENDING' });
    return { id: 'new' };
  });
});

describe('staff self-enrollment', () => {
  it('needs a mobile but no room', () => {
    expect(stayPersonReady(cook as any).ready).toBe(true);
    expect(stayPersonReady({ ...cook, mobile: null } as any).blockedReason).toMatch(/staff member has no 10-digit mobile/);
    expect(stayPersonReady({ mobile: '9000000001', roomNumber: '' }).blockedReason).toMatch(/room/);
    expect([stayPlace(cook as any), stayPlace({ roomNumber: ' 12 ' })]).toEqual(['Staff · Cook', '12']);
    expect([isStaffPlace('Staff · Cook'), isStaffPlace('12'), isStaffPlace(null)]).toEqual([true, false, false]);
  });

  it('confirms who they are, then registers them as staff', async () => {
    expect(await verifyPublicTenant('123456789012', '9000000001', '123456')).toMatchObject({ name: 'Ravi', personType: 'staff', role: 'Cook', alreadyEnrolled: false });
    expect(await submitPublicEnroll('123456789012', 'tok', files, null)).toMatchObject({ enrolled: true, accepted: 3 });
    expect(h.create.mock.calls[0][1]).toEqual({ personName: 'Ravi', referenceId: '9000000001', department: 'Staff · Cook' });
    expect(h.enroll.mock.calls[0][3].consentReference).toMatch(/^staff-self-enroll:9000000001:/);
  });
});

describe('staff.changed', () => {
  it('switches off someone who left and back on when they return', async () => {
    h.people = [person('a', '9000000001')];
    await changed({ mobile: '9000000001', role: 'Cook', status: 'INACTIVE' });
    expect(h.people[0].status).toBe('INACTIVE');
    expect(h.erase).toHaveBeenCalledTimes(1);
    await changed({ mobile: '9000000001', role: 'Guard', status: 'ACTIVE' });
    expect(h.people[0]).toMatchObject({ status: 'ACTIVE', department: 'Staff · Guard' });
    expect(h.bump).toHaveBeenCalledTimes(2);
    expect(h.erase).toHaveBeenCalledTimes(1);
  });

  it('follows a changed mobile, but never overwrites a record that already has it', async () => {
    h.people = [person('a', '9000000001')];
    await changed({ mobile: '9000000002', previousMobile: '9000000001', status: 'ACTIVE' });
    expect(h.people[0].referenceId).toBe('9000000002');
    h.people = [person('a', '9000000001'), person('b', '9000000002')];
    await changed({ mobile: '9000000002', previousMobile: '9000000001', status: 'ACTIVE' });
    expect(h.people.map((p) => p.referenceId)).toEqual(['9000000001', '9000000002']);
  });

  it('reports a staff member who has not enrolled', async () => {
    expect(await changed({ mobile: '9000000009', status: 'ACTIVE' })).toMatchObject({ matched: false, reason: 'person_not_enrolled' });
  });
});
