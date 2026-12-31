import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ sync: true, people: [] as any[], standings: [] as any[], sent: vi.fn(), bump: vi.fn(async () => 'v2'), erase: vi.fn(async (p: any) => { p.enrollmentStatus = 'REVOKED'; }) }));

vi.mock('../config/env', () => ({ env: { BACKGROUND_SYNC_ENABLED: h.sync } }));
vi.mock('../config/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock('../models', () => ({
  FaceTemplate: { scope: () => ({}) },
  Organization: { findByPk: async () => ({ id: 'org', vitaStayLinkCode: '123456789012' }) },
  RegisteredPerson: {
    findAll: async () => h.people,
    findOne: async ({ where }: any) => h.people.find((p) => p.referenceId === where.referenceId || p.id === where.id) ?? null,
  },
}));
vi.mock('../utils/cipher', () => ({ cipher: { decryptEmbedding: () => [1, 2, 3] }, templateAad: () => '' }));
vi.mock('./faceErase.service', () => ({ eraseFace: h.erase }));
vi.mock('./gallery.service', () => ({ bumpGalleryVersion: h.bump }));
vi.mock('./ingestion.service', () => ({ syncPolicyToStreams: vi.fn() }));
vi.mock('./suspensionReason', () => ({ rememberSuspension: vi.fn() }));
vi.mock('./tenancy.service', () => ({ runInTenant: (_id: string, fn: () => unknown) => fn() }));
vi.mock('./vitaStayLink', () => ({ fetchStayStandings: async () => h.standings, notifyStayEnrollment: h.sent }));

import { reconcileWithStay } from './vitaStaySync.service';

const person = (id: string, mobile: string, status: string, faces = 5) => ({
  id, referenceId: mobile, status, enrollmentStatus: 'ENROLLED', personName: id, department: '1',
  templates: Array.from({ length: faces }, (_, i) => ({ id: `${id}${i}`, encryptedEmbedding: 'x', qualityScore: 1 })),
  async update(patch: object) { Object.assign(this, patch); },
});
const standing = (mobile: string, status: string, extra = {}) => ({
  stayTenantId: 1, name: 'n', mobile, roomNumber: '1', status, faceInStay: true, faceCountInStay: 5, ...extra,
});

describe('reconcileWithStay', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('restores a paid person, suspends an unpaid one and sends only the missing faces', async () => {
    h.people = [
      person('paid', '9000000001', 'SUSPENDED'),
      person('unpaid', '9000000002', 'ACTIVE'),
      person('left', '9000000003', 'INACTIVE'),
    ];
    h.standings = [
      standing('9000000001', 'ACTIVE', { faceInStay: false, faceCountInStay: 0 }),
      standing('9000000002', 'SUSPENDED'),
      standing('9000000003', 'INACTIVE', { faceInStay: false }),
    ];
    expect(await reconcileWithStay('org')).toEqual({ statusChanged: 2, facesSent: 1 });
    expect(h.people.map((p) => p.status)).toEqual(['ACTIVE', 'SUSPENDED', 'INACTIVE']);
    expect(h.sent.mock.calls.map((c) => c[1].mobile)).toEqual(['9000000001']);
    expect(h.bump).toHaveBeenCalledTimes(1);
    // Only the person who left, never the one who owes rent. A second sync has nothing more to erase.
    expect(h.erase.mock.calls.map((c) => c[0].id)).toEqual(['left']);
    await reconcileWithStay('org');
    expect(h.erase).toHaveBeenCalledTimes(1);
  });

  it('keeps syncing the others when one erase fails', async () => {
    h.people = [person('left', '9000000003', 'ACTIVE'), person('unpaid', '9000000002', 'ACTIVE')];
    h.standings = [standing('9000000003', 'INACTIVE'), standing('9000000002', 'SUSPENDED')];
    h.erase.mockRejectedValueOnce(new Error('db down'));
    expect(await reconcileWithStay('org')).toMatchObject({ statusChanged: 2 });
    expect(h.people.map((p) => p.status)).toEqual(['INACTIVE', 'SUSPENDED']);
  });

  it('changes nothing when both apps already agree, or when Vita Stay sends no list', async () => {
    h.people = [person('paid', '9000000001', 'ACTIVE')];
    h.standings = [standing('9000000001', 'ACTIVE')];
    expect(await reconcileWithStay('org')).toEqual({ statusChanged: 0, facesSent: 0 });
    h.standings = [];
    expect(await reconcileWithStay('org')).toEqual({ statusChanged: 0, facesSent: 0 });
    expect(h.bump).not.toHaveBeenCalled();
  });
});
